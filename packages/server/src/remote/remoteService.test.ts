import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { RemoteConfig, VpnConfig, VpnStatusView } from '@workday/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EventHub } from '../events.js'
import type { LanListener } from './lanServer.js'
import { RemoteService } from './remoteService.js'
import type { CliResult, DevTunnelCli } from './devTunnelCli.js'
import type { TunnelProcess } from './tunnelSupervisor.js'

const REMOTE: RemoteConfig = {
  enabled: true,
  publicHost: 'workday.example.com',
  accessTeamDomain: 'team.cloudflareaccess.com',
  accessAud: 'aud-123',
  cloudflaredPath: '/usr/bin/cloudflared',
}

class QuietProcess implements TunnelProcess {
  killed = false
  private readonly exits: ((code: number | null) => void)[] = []

  onOutput(): void {
    // prints nothing
  }
  onExit(listener: (code: number | null) => void): void {
    this.exits.push(listener) // never exits on its own; a test calls exit()
  }
  exit(code: number | null): void {
    this.exits.forEach((listener) => {
      listener(code)
    })
  }
  onError(): void {
    // always starts
  }
  kill(): void {
    this.killed = true
  }
}

function fakeCli(path: string, run: (args: readonly string[]) => CliResult): DevTunnelCli {
  return {
    path,
    run: (_path, args) => Promise.resolve(run(args)),
    spawn: () => new QuietProcess(),
  }
}

function setup(token: string | null) {
  const spawned: { path: string; token: string | undefined }[] = []
  const killed = { count: 0 }
  const process: TunnelProcess = {
    onOutput: () => undefined,
    onExit: () => undefined,
    onError: () => undefined,
    kill: () => {
      killed.count += 1
    },
  }
  const service = new RemoteService({
    dataDir: mkdtempSync(join(tmpdir(), 'workday-remote-')),
    events: new EventHub(),
    now: () => new Date(),
    spawnTunnel: (path, _args, env) => {
      spawned.push({ path, token: env['TUNNEL_TOKEN'] })
      return process
    },
    loadTunnelToken: () => token,
    logError: () => undefined,
  })
  return { service, spawned, killed }
}

describe('RemoteService tunnel', () => {
  it('starts the tunnel once for an enabled config with a path and a token', () => {
    const { service, spawned } = setup('secret')

    service.configure(REMOTE)
    service.configure({ ...REMOTE })

    expect(spawned).toEqual([{ path: REMOTE.cloudflaredPath, token: 'secret' }])
    expect(service.status().tunnel).toBe('starting')
  })

  it('does not start without a token or a path', () => {
    const noToken = setup(null)
    const noPath = setup('secret')

    noToken.service.configure(REMOTE)
    noPath.service.configure({ ...REMOTE, cloudflaredPath: null })

    expect(noToken.spawned).toEqual([])
    expect(noPath.spawned).toEqual([])
    expect(noToken.service.status().tunnel).toBe('off')
  })

  it('stops the tunnel when remote is turned off', () => {
    const { service, killed } = setup('secret')
    service.configure(REMOTE)

    service.configure({ ...REMOTE, enabled: false })

    expect(killed.count).toBe(1)
    expect(service.status().tunnel).toBe('off')
  })
})

const VPN: VpnConfig = {
  enabled: true,
  address: '10.20.30.40',
  httpsPort: 8443,
  setupPort: 8444,
  allowedRanges: ['10.20.0.0/16'],
}

class FakeLan implements LanListener {
  readonly applied: (VpnConfig | null)[] = []
  readonly setupCalls: boolean[] = []
  apply(vpn: VpnConfig | null): Promise<void> {
    this.applied.push(vpn)
    return Promise.resolve()
  }
  setSetupOpen(open: boolean): Promise<void> {
    this.setupCalls.push(open)
    return Promise.resolve()
  }
  status(): VpnStatusView {
    return {
      server: 'running',
      serverDetail: null,
      addresses: [],
      httpsUrl: null,
      setupUrl: null,
      caFingerprint: null,
    }
  }
  stop(): Promise<void> {
    return Promise.resolve()
  }
}

describe('RemoteService vpn', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  function build(clock: { now: Date } = { now: new Date() }) {
    const events = new EventHub()
    const sent: string[] = []
    const service = new RemoteService({
      dataDir: mkdtempSync(join(tmpdir(), 'workday-remote-')),
      events,
      now: () => clock.now,
      sendPush: (_subscription, _payload, vapid) => {
        sent.push(vapid.subject)
        return Promise.resolve({ statusCode: 201 })
      },
      loadTunnelToken: () => null,
      spawnTunnel: () => new QuietProcess(),
      devTunnelCli: (path) =>
        fakeCli(path, () => ({ code: 0, stdout: 'Not logged in.', stderr: '' })),
      logError: () => undefined,
    })
    return { service, events, sent, lan: new FakeLan() }
  }

  it('turning vpn off closes only vpn sockets', () => {
    const { service, events, lan } = build()
    const closeAll = vi.spyOn(events, 'closeAllDevices')
    service.attachLan(lan)

    service.configureVpn({ ...VPN, enabled: false })

    expect(closeAll).toHaveBeenCalledWith('vpn')
    expect(closeAll).not.toHaveBeenCalledWith()
    expect(lan.applied).toEqual([null, { ...VPN, enabled: false }])
  })

  it('dev tunnel sockets close only when the mode goes from on to off, not on every settings save', () => {
    const { service, events } = build()
    const closeAll = vi.spyOn(events, 'closeAllDevices')
    const tunnel = {
      enabled: true,
      tunnelId: 'abc123x.asse',
      publicHost: 'abc123x-4870.asse.devtunnels.ms',
      cliPath: null,
    }

    service.configureDevTunnel(null)
    service.configureDevTunnel(null)
    expect(closeAll).not.toHaveBeenCalled()

    service.configureDevTunnel(tunnel)
    service.configureDevTunnel({ ...tunnel, enabled: false })
    expect(closeAll).toHaveBeenCalledTimes(1)
    expect(closeAll).toHaveBeenCalledWith('loopback')
  })

  it('the setup server opens with pairing and closes once it expires', () => {
    vi.useFakeTimers()
    const clock = { now: new Date('2026-01-01T00:00:00Z') }
    const { service, lan } = build(clock)
    service.attachLan(lan)

    service.openPairing()
    expect(lan.setupCalls).toEqual([true])

    clock.now = new Date(clock.now.getTime() + 6 * 60_000)
    vi.advanceTimersByTime(10_000)
    expect(lan.setupCalls).toEqual([true, false])

    vi.advanceTimersByTime(30_000)
    expect(lan.setupCalls).toEqual([true, false])
  })

  it('push origin prefers Cloudflare, then the vpn', async () => {
    const { service, sent } = build()
    const device = { endpoint: 'https://push/1', keys: { p256dh: 'a', auth: 'b' } }
    const { code } = service.openPairing()
    const submitted = service.submitPairing(code ?? '', 'Phone', { email: null, ip: null })
    await service.approvePairing()
    const id = service.status().devices[0]?.id ?? ''
    await service.setPushSubscription(id, device)
    expect(submitted.ok).toBe(true)

    service.configureVpn(VPN)
    await service.push.sendToDevice(id, { title: 't', body: 'b', url: '/', tag: 'x' })
    service.configure(REMOTE)
    await service.push.sendToDevice(id, { title: 't', body: 'b', url: '/', tag: 'x' })

    expect(sent).toEqual(['https://10.20.30.40:8443', 'https://workday.example.com'])
  })
})

describe('RemoteService dev tunnel', () => {
  const TUNNEL = {
    enabled: true,
    tunnelId: 'abc123x.asse',
    publicHost: 'abc123x-4870.asse.devtunnels.ms',
    cliPath: 'C:\\tools\\devtunnel.exe',
  }

  function build() {
    const spawned: { path: string; args: readonly string[] }[] = []
    const hosts: QuietProcess[] = []
    const events = new EventHub()
    const sent: string[] = []
    const cli = { userShow: 'Logged in as nam.nguyen@nois.vn using Microsoft.' }
    const service = new RemoteService({
      dataDir: mkdtempSync(join(tmpdir(), 'workday-remote-')),
      events,
      now: () => new Date(),
      sendPush: (_subscription, _payload, vapid) => {
        sent.push(vapid.subject)
        return Promise.resolve({ statusCode: 201 })
      },
      spawnTunnel: (path, args) => {
        spawned.push({ path, args })
        const host = new QuietProcess()
        hosts.push(host)
        return host
      },
      devTunnelCli: (path) => fakeCli(path, () => ({ code: 0, stdout: cli.userShow, stderr: '' })),
      loadTunnelToken: () => null,
      logError: () => undefined,
    })
    return { service, events, spawned, hosts, sent, cli }
  }

  it('runs host <tunnelId> for an enabled config, once across repeated saves', () => {
    const { service, spawned } = build()

    service.configureDevTunnel(TUNNEL)
    service.configureDevTunnel({ ...TUNNEL })

    expect(spawned).toEqual([{ path: TUNNEL.cliPath, args: ['host', 'abc123x.asse'] }])
    expect(service.status().devTunnel.tunnel).toBe('starting')
  })

  it('turning it off stops the host and closes the device sockets', () => {
    const { service, events, hosts } = build()
    const closeAll = vi.spyOn(events, 'closeAllDevices')
    service.configureDevTunnel(TUNNEL)

    service.configureDevTunnel({ ...TUNNEL, enabled: false })

    expect(hosts[0]?.killed).toBe(true)
    expect(closeAll).toHaveBeenCalledWith('loopback')
    expect(service.status().devTunnel.tunnel).toBe('off')
  })

  it('checks the CLI and account on configure and shows them in the status', async () => {
    const { service } = build()

    service.configureDevTunnel(TUNNEL)
    await vi.waitFor(() => {
      expect(service.status().devTunnel.account).toBe('nam.nguyen@nois.vn')
    })

    expect(service.status().devTunnel.cliFound).toBe(true)
  })

  it('a failed host re-checks the account, so a lapsed CLI sign-in shows Sign in', async () => {
    const { service, hosts, cli } = build()
    service.configureDevTunnel(TUNNEL)
    await vi.waitFor(() => {
      expect(service.status().devTunnel.account).toBe('nam.nguyen@nois.vn')
    })

    cli.userShow = 'Not logged in.'
    hosts[0]?.exit(1)

    await vi.waitFor(() => {
      expect(service.status().devTunnel.account).toBeNull()
    })
    expect(service.status().devTunnel.tunnel).toBe('failed')
  })

  it('checks the CLI before any tunnel exists, so a fresh setup does not say it is missing', async () => {
    const { service } = build()

    service.configureDevTunnel(null)
    await vi.waitFor(() => {
      expect(service.status().devTunnel.cliFound).toBe(true)
    })

    expect(service.status().devTunnel.account).toBe('nam.nguyen@nois.vn')
  })

  it('push origin prefers Cloudflare, then Dev Tunnels, then the vpn', async () => {
    const { service, sent } = build()
    const device = { endpoint: 'https://push/1', keys: { p256dh: 'a', auth: 'b' } }
    const { code } = service.openPairing()
    service.submitPairing(code ?? '', 'Phone', { email: null, ip: null })
    await service.approvePairing()
    const id = service.status().devices[0]?.id ?? ''
    await service.setPushSubscription(id, device)
    const push = (): Promise<unknown> =>
      service.push.sendToDevice(id, { title: 't', body: 'b', url: '/', tag: 'x' })

    service.configureVpn(VPN)
    service.configureDevTunnel({ ...TUNNEL, enabled: false })
    await push()
    service.configureDevTunnel(TUNNEL)
    await push()
    service.configure(REMOTE)
    await push()

    expect(sent).toEqual([
      'https://10.20.30.40:8443',
      'https://abc123x-4870.asse.devtunnels.ms',
      'https://workday.example.com',
    ])
  })
})

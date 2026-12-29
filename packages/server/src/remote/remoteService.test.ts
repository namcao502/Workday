import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { VpnConfig, VpnStatusView } from '@workmate/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EventHub } from '../events.js'
import type { LanListener } from './lanServer.js'
import { RemoteService } from './remoteService.js'
import type { CliResult, DevTunnelCli } from './devTunnelCli.js'
import type { TunnelProcess } from './tunnelSupervisor.js'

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

function fakeCli(
  path: string,
  run: (args: readonly string[]) => CliResult,
  spawn: () => TunnelProcess = () => new QuietProcess(),
): DevTunnelCli {
  return {
    path,
    run: (_path, args) => Promise.resolve(run(args)),
    spawn,
  }
}

// `devtunnel user login -d`: prints its device code, then waits until a test ends it.
class LoginProcess implements TunnelProcess {
  private readonly exits: ((code: number | null) => void)[] = []

  constructor(private readonly code: string) {}

  onOutput(listener: (line: string) => void): void {
    queueMicrotask(() => {
      listener(
        `To sign in, use a web browser to open the page https://microsoft.com/devicelogin and enter the code ${this.code} to authenticate.`,
      )
    })
  }
  onExit(listener: (code: number | null) => void): void {
    this.exits.push(listener)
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
    // a test ends it with exit()
  }
}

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
      dataDir: mkdtempSync(join(tmpdir(), 'workmate-remote-')),
      events,
      now: () => clock.now,
      sendPush: (_subscription, _payload, vapid) => {
        sent.push(vapid.subject)
        return Promise.resolve({ statusCode: 201 })
      },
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

  it('push links go to the vpn address while only the vpn is on', async () => {
    const { service, sent } = build()
    const device = { endpoint: 'https://push/1', keys: { p256dh: 'a', auth: 'b' } }
    const { code } = service.openPairing()
    const submitted = service.submitPairing(code ?? '', 'Phone', { ip: null })
    await service.approvePairing()
    const id = service.status().devices[0]?.id ?? ''
    await service.setPushSubscription(id, device)
    expect(submitted.ok).toBe(true)

    service.configureVpn(VPN)
    await service.push.sendToDevice(id, { title: 't', body: 'b', url: '/', tag: 'x' })

    expect(sent).toEqual(['https://10.20.30.40:8443'])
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
    const logins: LoginProcess[] = []
    const codes: { url: string; code: string }[] = []
    const service = new RemoteService({
      dataDir: mkdtempSync(join(tmpdir(), 'workmate-remote-')),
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
      devTunnelCli: (path) =>
        fakeCli(
          path,
          () => ({ code: 0, stdout: cli.userShow, stderr: '' }),
          () => {
            const login = new LoginProcess(`CODE${String(logins.length + 1)}`)
            logins.push(login)
            return login
          },
        ),
      onDevTunnelSignIn: (code) => {
        codes.push(code)
      },
      logError: () => undefined,
    })
    return { service, events, spawned, hosts, sent, cli, logins, codes }
  }

  // Signed in at first, then the CLI's sign-in lapses and the host exits.
  async function lapse(built: ReturnType<typeof build>): Promise<void> {
    built.service.configureDevTunnel(TUNNEL)
    await vi.waitFor(() => {
      expect(built.service.status().devTunnel.account).toBe('nam.nguyen@nois.vn')
    })
    built.cli.userShow = 'Not logged in.'
    built.hosts[built.hosts.length - 1]?.exit(1)
  }

  it('a lapsed sign-in with the tunnel on starts the device-code login itself and hands the code on', async () => {
    const built = build()
    await lapse(built)

    await vi.waitFor(() => {
      expect(built.codes).toEqual([{ url: 'https://microsoft.com/devicelogin', code: 'CODE1' }])
    })
    expect(built.service.status().devTunnel.login?.code).toBe('CODE1')

    // The host keeps failing while the code waits: no second login meanwhile.
    built.hosts[built.hosts.length - 1]?.exit(1)
    await built.service.refreshDevTunnel()
    expect(built.logins).toHaveLength(1)
  })

  it('hands out at most four codes per lapse, and starts counting again once signed in', async () => {
    const built = build()
    await lapse(built)
    for (let index = 1; index <= 5; index += 1) {
      await vi.waitFor(() => {
        expect(built.logins.length).toBeGreaterThanOrEqual(Math.min(index, 4))
      })
      // The code expired unused; the next host failure re-checks the account.
      built.logins[built.logins.length - 1]?.exit(1)
      await vi.waitFor(() => {
        expect(built.service.status().devTunnel.login).toBeNull()
      })
      await built.service.refreshDevTunnel()
    }
    expect(built.codes).toHaveLength(4)

    built.cli.userShow = 'Logged in as nam.nguyen@nois.vn using Microsoft.'
    await built.service.refreshDevTunnel()
    built.cli.userShow = 'Not logged in.'
    await built.service.refreshDevTunnel()
    await vi.waitFor(() => {
      expect(built.codes).toHaveLength(5)
    })
  })

  it('a sign-in started from Settings, at the PC, hands no code on', async () => {
    const built = build()
    built.cli.userShow = 'Not logged in.'
    built.service.configureDevTunnel(null)
    await vi.waitFor(() => {
      expect(built.service.status().devTunnel.cliFound).toBe(true)
    })

    await built.service.startDevTunnelLogin()

    await vi.waitFor(() => {
      expect(built.service.status().devTunnel.login?.code).toBe('CODE1')
    })
    expect(built.codes).toEqual([])
  })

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

  it('push origin prefers Dev Tunnels, then the vpn', async () => {
    const { service, sent } = build()
    const device = { endpoint: 'https://push/1', keys: { p256dh: 'a', auth: 'b' } }
    const { code } = service.openPairing()
    service.submitPairing(code ?? '', 'Phone', { ip: null })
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

    expect(sent).toEqual(['https://10.20.30.40:8443', 'https://abc123x-4870.asse.devtunnels.ms'])
  })
})

import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { FastifyInstance } from 'fastify'
import type { DevTunnelConfig, VpnConfig } from '@workday/core'
import { beforeAll, afterEach, describe, expect, it, vi } from 'vitest'
import { LOOPBACK_HEADERS, newDataDir, type TestApp } from '../testing/testApp.js'
import {
  buildRemoteApp,
  DEV_TUNNEL_HOST,
  devTunnelHeaders,
  ENABLED_DEV_TUNNEL,
  ENABLED_REMOTE,
  pairDevice,
  PUBLIC_HOST,
  PUBLIC_ORIGIN,
  remoteHeaders,
} from '../testing/remoteTestApp.js'
import { hashToken } from './deviceStore.js'
import { loadOrCreateLanTls } from './lanCertificates.js'
import { classifyRequest, type VpnSurface } from './remoteGate.js'

const openApps: FastifyInstance[] = []

afterEach(async () => {
  await Promise.all(openApps.splice(0).map((app) => app.close()))
})

async function remoteApp(...args: Parameters<typeof buildRemoteApp>): Promise<TestApp> {
  const testApp = await buildRemoteApp(...args)
  openApps.push(testApp.app)
  return testApp
}

const NO_DEV_TUNNEL = { cloudflare: PUBLIC_HOST, devTunnel: null }
const NO_HOSTS = { cloudflare: null, devTunnel: null }
const BOTH_HOSTS = { cloudflare: PUBLIC_HOST, devTunnel: DEV_TUNNEL_HOST }

describe('classifyRequest', () => {
  it('a loopback request without proxy headers stays local', () => {
    expect(classifyRequest({ host: '127.0.0.1:4870' }, BOTH_HOSTS)).toBe('local')
    expect(classifyRequest({ host: 'localhost:4870' }, NO_HOSTS)).toBe('local')
  })

  it('a request through the Vite dev proxy stays local', () => {
    const headers = { host: 'localhost:5173', origin: 'http://localhost:5173' }
    expect(classifyRequest(headers, BOTH_HOSTS)).toBe('local')
  })

  it('a request with cf-ray is cloudflare even with a loopback Host', () => {
    const headers = { host: '127.0.0.1:4870', 'cf-ray': 'x' }
    expect(classifyRequest(headers, NO_DEV_TUNNEL)).toBe('cloudflare')
    expect(classifyRequest(headers, NO_HOSTS)).toBe('cloudflare')
    expect(classifyRequest({ host: `${PUBLIC_HOST}:443` }, NO_DEV_TUNNEL)).toBe('cloudflare')
  })

  it('the Dev Tunnels host is devTunnel, with or without :443, any case', () => {
    const forwarded = { 'x-forwarded-for': '203.0.113.9' }
    expect(classifyRequest({ host: DEV_TUNNEL_HOST, ...forwarded }, BOTH_HOSTS)).toBe('devTunnel')
    expect(classifyRequest({ host: `${DEV_TUNNEL_HOST}:443` }, BOTH_HOSTS)).toBe('devTunnel')
    expect(classifyRequest({ host: DEV_TUNNEL_HOST.toUpperCase() }, BOTH_HOSTS)).toBe('devTunnel')
  })

  it('a loopback Host with x-forwarded-for or x-forwarded-host is proxied', () => {
    const host = 'localhost:4870'
    expect(classifyRequest({ host, 'x-forwarded-for': '203.0.113.9' }, BOTH_HOSTS)).toBe('proxied')
    const forwardedHost = { host, 'x-forwarded-host': 'x.devtunnels.ms' }
    expect(classifyRequest(forwardedHost, BOTH_HOSTS)).toBe('proxied')
  })
})

describe('remote gate', () => {
  it('a loopback request still reaches every route', async () => {
    const { app } = await remoteApp()

    const reply = await app.inject({ url: '/api/remote', headers: LOOPBACK_HEADERS })

    expect(reply.statusCode).toBe(200)
  })

  it('remote is refused while remote access is off', async () => {
    const off = await remoteApp({ ...ENABLED_REMOTE, enabled: false })
    const unset = await remoteApp(null)
    const headers = { ...remoteHeaders(), host: LOOPBACK_HEADERS.host }

    const replies = await Promise.all([
      off.app.inject({ url: '/api/health', headers: remoteHeaders() }),
      unset.app.inject({ url: '/api/health', headers }),
    ])

    for (const reply of replies) {
      expect(reply.statusCode).toBe(403)
      expect(reply.json()).toEqual({ ok: false, error: { code: 'remoteDisabled' } })
    }
  })

  it('a remote request without a valid Access JWT gets 403', async () => {
    const { app } = await remoteApp()
    const withoutJwt = Object.fromEntries(
      Object.entries(remoteHeaders()).filter(([name]) => name !== 'cf-access-jwt-assertion'),
    )

    const missing = await app.inject({ url: '/', headers: withoutJwt })
    const forged = await app.inject({
      url: '/api/health',
      headers: { ...withoutJwt, cookie: 'CF_Authorization=forged' },
    })

    for (const reply of [missing, forged]) {
      expect(reply.statusCode).toBe(403)
      expect(reply.json()).toEqual({ ok: false, error: { code: 'accessRequired' } })
    }
  })

  it('the SPA shell loads remotely without a device', async () => {
    const clientDist = mkdtempSync(join(tmpdir(), 'workday-client-'))
    writeFileSync(join(clientDist, 'index.html'), '<!doctype html>')
    const { app } = await remoteApp(ENABLED_REMOTE, { clientDist })

    const shell = await app.inject({ url: '/board', headers: remoteHeaders() })
    const me = await app.inject({ url: '/api/me', headers: remoteHeaders() })

    expect(shell.statusCode).toBe(200)
    expect(shell.body).toBe('<!doctype html>')
    expect(me.json()).toEqual({ mode: 'unpaired' })
  })

  it('an unpaired remote api call gets 401 notPaired', async () => {
    const { app } = await remoteApp()

    const plain = await app.inject({ url: '/api/board', headers: remoteHeaders() })
    const encoded = await app.inject({ url: '/%61pi/board', headers: remoteHeaders() })
    const wrongToken = await app.inject({ url: '/api/board', headers: remoteHeaders('nope') })

    for (const reply of [plain, encoded, wrongToken]) {
      expect(reply.statusCode).toBe(401)
      expect(reply.json()).toEqual({ ok: false, error: { code: 'notPaired' } })
    }
  })

  it('paired device reaches a route without access config', async () => {
    const testApp = await remoteApp()
    const token = await pairDevice(testApp)

    const remoteView = await testApp.app.inject({
      url: '/api/remote',
      headers: remoteHeaders(token),
    })
    const settings = await testApp.app.inject({
      url: '/api/settings',
      headers: remoteHeaders(token),
    })
    const action = await testApp.app.inject({
      method: 'POST',
      url: '/api/board/MDP-1/done',
      headers: remoteHeaders(token),
    })

    expect(remoteView.statusCode).toBe(200)
    expect(settings.statusCode).toBe(200)
    expect(action.statusCode).not.toBe(403)
    expect(action.statusCode).not.toBe(401)
  })

  it('unpaired device is refused on a former local-only route', async () => {
    const { app } = await remoteApp()

    const replies = await Promise.all([
      app.inject({ url: '/api/remote', headers: remoteHeaders() }),
      app.inject({ url: '/api/settings', headers: remoteHeaders('nope') }),
    ])

    for (const reply of replies) {
      expect(reply.statusCode).toBe(401)
      expect(reply.json()).toEqual({ ok: false, error: { code: 'notPaired' } })
    }
  })

  it('a remote POST with a foreign Origin gets 403', async () => {
    const testApp = await remoteApp()
    const token = await pairDevice(testApp)
    const payload = { date: '2026-11-10', tickets: ['MDP-1'], minutes: null }

    const foreign = await testApp.app.inject({
      method: 'POST',
      url: '/api/timesheet/queue',
      headers: { ...remoteHeaders(token), origin: 'https://evil.example' },
      payload,
    })
    const own = await testApp.app.inject({
      method: 'POST',
      url: '/api/timesheet/queue',
      headers: remoteHeaders(token),
      payload,
    })

    expect(foreign.statusCode).toBe(403)
    expect(foreign.json()).toEqual({ ok: false, error: { code: 'forbidden' } })
    expect(own.statusCode).toBe(200)
  })

  it('a remote pair POST with a foreign Origin gets 403', async () => {
    const { app } = await remoteApp()
    await app.inject({ method: 'POST', url: '/api/remote/pairing', headers: LOOPBACK_HEADERS })

    const reply = await app.inject({
      method: 'POST',
      url: '/api/pair',
      headers: { ...remoteHeaders(), origin: 'https://evil.example' },
      payload: { code: 'ABCDEF', name: 'iPhone' },
    })

    expect(reply.statusCode).toBe(403)
    expect(reply.json()).toEqual({ ok: false, error: { code: 'forbidden' } })
  })
})

describe('dev tunnel surface', () => {
  async function tunnelApp(
    devTunnel: DevTunnelConfig | null = ENABLED_DEV_TUNNEL,
  ): Promise<TestApp> {
    const testApp = await buildRemoteApp(ENABLED_REMOTE, devTunnel === null ? {} : { devTunnel })
    openApps.push(testApp.app)
    return testApp
  }

  // Pairs the way a phone does through the tunnel; returns the device token.
  async function pairThroughTunnel(testApp: TestApp): Promise<string> {
    const { app, services } = testApp
    const { code } = services.remote.openPairing()
    const submitted = await app.inject({
      method: 'POST',
      url: '/api/pair',
      headers: devTunnelHeaders(),
      payload: { code, name: 'iPhone' },
    })
    const { requestId } = submitted.json<{ requestId: string }>()
    await services.remote.approvePairing()
    const status = await app.inject({
      url: `/api/pair/status?id=${requestId}`,
      headers: devTunnelHeaders(),
    })
    return /^wd_device=([^;]+);/.exec(String(status.headers['set-cookie']))?.[1] ?? ''
  }

  it('is refused while the mode is off or unset', async () => {
    const off = await tunnelApp({ ...ENABLED_DEV_TUNNEL, enabled: false })
    const unset = await tunnelApp(null)

    const replies = await Promise.all([
      off.app.inject({ url: '/api/health', headers: devTunnelHeaders() }),
      unset.app.inject({ url: '/api/health', headers: devTunnelHeaders() }),
    ])

    expect(replies[0].statusCode).toBe(403)
    expect(replies[0].json()).toEqual({ ok: false, error: { code: 'remoteDisabled' } })
    // Unset: the Host itself is unknown, so the Host check refuses first.
    expect(replies[1].statusCode).toBe(403)
  })

  it('an unpaired api call gets 401 notPaired and needs no Access JWT', async () => {
    const { app } = await tunnelApp()

    const reply = await app.inject({ url: '/api/board', headers: devTunnelHeaders() })

    expect(reply.statusCode).toBe(401)
    expect(reply.json()).toEqual({ ok: false, error: { code: 'notPaired' } })
  })

  it('a paired device reaches a route, and a POST needs the tunnel Origin', async () => {
    const testApp = await tunnelApp()
    const token = await pairThroughTunnel(testApp)
    const payload = { date: '2026-11-10', tickets: ['MDP-1'], minutes: null }

    const settings = await testApp.app.inject({
      url: '/api/settings',
      headers: devTunnelHeaders(token),
    })
    const foreign = await testApp.app.inject({
      method: 'POST',
      url: '/api/timesheet/queue',
      headers: { ...devTunnelHeaders(token), origin: 'https://evil.example' },
      payload,
    })

    expect(settings.statusCode).toBe(200)
    expect(foreign.statusCode).toBe(403)
    expect(foreign.json()).toEqual({ ok: false, error: { code: 'forbidden' } })
  })

  it('a device paired before the way was kept gets it from its first request', async () => {
    const token = 'older-device-token'
    const testApp = await remoteApp(ENABLED_REMOTE, {
      devTunnel: ENABLED_DEV_TUNNEL,
      devices: [
        {
          id: 'old',
          name: 'iPhone',
          tokenHash: hashToken(token),
          createdAt: '2026-12-01T00:00:00Z',
        },
      ],
    })
    expect(testApp.services.remote.status().devices[0]?.via).toBeNull()

    await testApp.app.inject({ url: '/api/board', headers: devTunnelHeaders(token) })

    await vi.waitFor(() => {
      expect(testApp.services.remote.status().devices[0]?.via).toBe('devTunnel')
    })
  })

  it('a paired phone cannot touch secrets or access: backup, tokens, pairing and devices are PC-only', async () => {
    const testApp = await remoteApp(ENABLED_REMOTE, { devTunnel: ENABLED_DEV_TUNNEL })
    const token = await pairThroughTunnel(testApp)
    const call = (method: 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) =>
      testApp.app.inject({
        method,
        url,
        headers: devTunnelHeaders(token),
        ...(payload === undefined ? {} : { payload }),
      })

    const refused = [
      await call('POST', '/api/backup/export', { password: 'long enough' }),
      await call('PUT', '/api/settings', { jiraApiToken: 'stolen' }),
      await call('PUT', '/api/settings', { workspace: { devRepo: 'C:/x' } }),
      await call('POST', '/api/remote/pairing'),
      await call('DELETE', '/api/remote/devices/any'),
    ]
    for (const reply of refused) {
      expect(reply.statusCode).toBe(403)
      expect(reply.json()).toEqual({ ok: false, error: { code: 'localOnly' } })
    }

    // Personal settings still change from the phone.
    const theme = await call('PUT', '/api/settings', { theme: 'light', notices: {} })
    expect(theme.statusCode).toBe(200)
  })

  it('a device unused for over 30 days is unpaired and has to pair again', async () => {
    const token = 'idle-device-token'
    const testApp = await remoteApp(ENABLED_REMOTE, {
      devTunnel: ENABLED_DEV_TUNNEL,
      devices: [
        {
          id: 'idle',
          name: 'Old phone',
          tokenHash: hashToken(token),
          createdAt: '2026-01-01T00:00:00Z',
          lastSeenAt: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString(),
        },
      ],
    })

    const reply = await testApp.app.inject({ url: '/api/board', headers: devTunnelHeaders(token) })

    expect(reply.statusCode).toBe(401)
    expect(reply.json()).toEqual({ ok: false, error: { code: 'notPaired' } })
    await vi.waitFor(() => {
      expect(testApp.services.remote.status().devices).toEqual([])
    })
  })

  it('records the first x-forwarded-for address as the pairing ip', async () => {
    const testApp = await tunnelApp()
    const { code } = testApp.services.remote.openPairing()

    await testApp.app.inject({
      method: 'POST',
      url: '/api/pair',
      headers: devTunnelHeaders(),
      payload: { code, name: 'iPhone' },
    })

    expect(testApp.services.remote.status().pairing.pending?.ip).toBe('203.0.113.9')
    expect(testApp.services.remote.status().pairing.pending?.via).toBe('devTunnel')
    await testApp.services.remote.approvePairing()
    expect(testApp.services.remote.status().devices[0]?.via).toBe('devTunnel')
  })

  it('the events socket accepts the tunnel Origin from a paired device only', async () => {
    const testApp = await tunnelApp()
    const token = await pairThroughTunnel(testApp)

    const socket = await testApp.app.injectWS('/api/events', {
      headers: devTunnelHeaders(token),
    })
    socket.terminate()
    const foreign = testApp.app.injectWS('/api/events', {
      headers: { ...devTunnelHeaders(token), origin: 'https://evil.example' },
    })

    await expect(foreign).rejects.toThrow()
  })
})

const VPN_ADDRESS = '10.20.30.40'
const VPN_HOST = `${VPN_ADDRESS}:8443`
const VPN_ORIGIN = `https://${VPN_HOST}`
const INSIDE = '10.20.5.6'
const VPN: VpnConfig = {
  enabled: true,
  address: VPN_ADDRESS,
  httpsPort: 8443,
  setupPort: 8444,
  allowedRanges: ['10.20.0.0/16'],
}

describe('vpn surface', () => {
  let surface: VpnSurface

  beforeAll(async () => {
    const tls = await loadOrCreateLanTls(newDataDir(), VPN_ADDRESS, new Date())
    surface = { host: VPN_HOST, origin: VPN_ORIGIN, tls: { key: tls.key, cert: tls.cert } }
  })

  async function vpnApp(vpn: VpnConfig | null = VPN, clientDist?: string): Promise<TestApp> {
    const testApp = await buildRemoteApp(ENABLED_REMOTE, {
      surface,
      ...(vpn === null ? {} : { vpn }),
      ...(clientDist === undefined ? {} : { clientDist }),
    })
    openApps.push(testApp.app)
    return testApp
  }

  const vpnHeaders = (token?: string): Record<string, string> => ({
    host: VPN_HOST,
    origin: VPN_ORIGIN,
    ...(token === undefined ? {} : { cookie: `wd_device=${token}` }),
  })

  // Pairs the way a phone on the VPN does; returns the device token.
  async function pairOnVpn(testApp: TestApp): Promise<string> {
    const { app, services } = testApp
    const { code } = services.remote.openPairing()
    const submitted = await app.inject({
      method: 'POST',
      url: '/api/pair',
      remoteAddress: `::ffff:${INSIDE}`,
      headers: vpnHeaders(),
      payload: { code, name: 'iPhone' },
    })
    const { requestId } = submitted.json<{ requestId: string }>()
    await services.remote.approvePairing()
    const status = await app.inject({
      url: `/api/pair/status?id=${requestId}`,
      remoteAddress: INSIDE,
      headers: vpnHeaders(),
    })
    return /^wd_device=([^;]+);/.exec(String(status.headers['set-cookie']))?.[1] ?? ''
  }

  it('a vpn request from outside the allowed ranges gets 403 even for the app shell', async () => {
    const clientDist = mkdtempSync(join(tmpdir(), 'workday-client-'))
    writeFileSync(join(clientDist, 'index.html'), '<!doctype html>')
    const { app } = await vpnApp(VPN, clientDist)

    const outside = await app.inject({
      url: '/',
      remoteAddress: '192.168.1.9',
      headers: vpnHeaders(),
    })
    const inside = await app.inject({ url: '/', remoteAddress: INSIDE, headers: vpnHeaders() })

    expect(outside.statusCode).toBe(403)
    expect(outside.json()).toEqual({ ok: false, error: { code: 'forbidden' } })
    expect(inside.statusCode).toBe(200)
  })

  it('a vpn request with a foreign Host gets 403', async () => {
    const { app } = await vpnApp()

    const replies = await Promise.all(
      [LOOPBACK_HEADERS.host, PUBLIC_HOST, '10.20.30.40:9999'].map((host) =>
        app.inject({ url: '/api/me', remoteAddress: INSIDE, headers: { host } }),
      ),
    )

    for (const reply of replies) {
      expect(reply.statusCode).toBe(403)
    }
  })

  it('vpn is refused while it is turned off', async () => {
    const off = await vpnApp({ ...VPN, enabled: false })
    const unset = await vpnApp(null)

    for (const { app } of [off, unset]) {
      const reply = await app.inject({
        url: '/api/me',
        remoteAddress: INSIDE,
        headers: vpnHeaders(),
      })
      expect(reply.statusCode).toBe(403)
      expect(reply.json()).toEqual({ ok: false, error: { code: 'remoteDisabled' } })
    }
  })

  it('an unpaired vpn api call gets 401 notPaired and needs no Access JWT', async () => {
    const { app } = await vpnApp()

    const board = await app.inject({
      url: '/api/board',
      remoteAddress: INSIDE,
      headers: vpnHeaders(),
    })
    const me = await app.inject({ url: '/api/me', remoteAddress: INSIDE, headers: vpnHeaders() })

    expect(board.statusCode).toBe(401)
    expect(board.json()).toEqual({ ok: false, error: { code: 'notPaired' } })
    expect(me.json()).toEqual({ mode: 'unpaired' })
  })

  it('paired device on the vpn reaches a route without access config', async () => {
    const testApp = await vpnApp()
    const token = await pairOnVpn(testApp)

    const settings = await testApp.app.inject({
      url: '/api/settings',
      remoteAddress: INSIDE,
      headers: vpnHeaders(token),
    })
    const action = await testApp.app.inject({
      method: 'POST',
      url: '/api/board/MDP-1/done',
      remoteAddress: INSIDE,
      headers: vpnHeaders(token),
    })

    expect(settings.statusCode).toBe(200)
    expect(action.statusCode).not.toBe(403)
    expect(action.statusCode).not.toBe(401)
  })

  it('a vpn POST with an Origin other than the vpn origin gets 403', async () => {
    const { app } = await vpnApp()

    const reply = await app.inject({
      method: 'POST',
      url: '/api/pair',
      remoteAddress: INSIDE,
      headers: { ...vpnHeaders(), origin: PUBLIC_ORIGIN },
      payload: { code: 'ABCDEF', name: 'iPhone' },
    })

    expect(reply.statusCode).toBe(403)
    expect(reply.json()).toEqual({ ok: false, error: { code: 'forbidden' } })
  })

  it('pairing over the vpn records the socket address as the ip', async () => {
    const testApp = await vpnApp()
    const { code } = testApp.services.remote.openPairing()

    await testApp.app.inject({
      method: 'POST',
      url: '/api/pair',
      remoteAddress: `::ffff:${INSIDE}`,
      headers: vpnHeaders(),
      payload: { code, name: 'iPhone' },
    })

    expect(testApp.services.remote.status().pairing.pending?.ip).toBe(INSIDE)
    expect(testApp.services.remote.status().pairing.pending?.via).toBe('vpn')
    await testApp.services.remote.approvePairing()
    expect(testApp.services.remote.status().devices[0]?.via).toBe('vpn')
  })

  it('the loopback surface still refuses a tunnel request without an Access JWT', async () => {
    const { app } = await remoteApp()
    const withoutJwt = Object.fromEntries(
      Object.entries(remoteHeaders()).filter(([name]) => name !== 'cf-access-jwt-assertion'),
    )

    const reply = await app.inject({ url: '/api/health', headers: withoutJwt })

    expect(reply.statusCode).toBe(403)
    expect(reply.json()).toEqual({ ok: false, error: { code: 'accessRequired' } })
  })
})

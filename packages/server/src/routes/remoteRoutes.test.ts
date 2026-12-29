import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { RemoteStatusView, VpnConfig } from '@workmate/core'
import type { FastifyInstance } from 'fastify'
import type { DevTunnelCli } from '../remote/devTunnelCli.js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  buildRemoteApp,
  ENABLED_DEV_TUNNEL,
  pairDevice,
  devTunnelHeaders,
} from '../testing/remoteTestApp.js'
import { LOOPBACK_HEADERS, type TestApp } from '../testing/testApp.js'

const openApps: FastifyInstance[] = []

afterEach(async () => {
  vi.restoreAllMocks()
  await Promise.all(openApps.splice(0).map((app) => app.close()))
})

async function remoteApp(): Promise<TestApp> {
  const testApp = await buildRemoteApp()
  openApps.push(testApp.app)
  return testApp
}

async function remoteStatus(testApp: TestApp): Promise<RemoteStatusView> {
  const reply = await testApp.app.inject({ url: '/api/remote', headers: LOOPBACK_HEADERS })
  return reply.json<RemoteStatusView>()
}

describe('remote routes', () => {
  it('pairing sets the device cookie once after approve', async () => {
    const testApp = await remoteApp()
    const { app } = testApp
    const opened = await app.inject({
      method: 'POST',
      url: '/api/remote/pairing',
      headers: LOOPBACK_HEADERS,
    })
    const { code } = opened.json<{ code: string }>()
    const wrong = await app.inject({
      method: 'POST',
      url: '/api/pair',
      headers: devTunnelHeaders(),
      payload: { code: 'ZZZZZZ', name: 'iPhone' },
    })
    const submitted = await app.inject({
      method: 'POST',
      url: '/api/pair',
      headers: devTunnelHeaders(),
      payload: { code, name: 'iPhone' },
    })
    const { requestId } = submitted.json<{ requestId: string }>()
    const statusUrl = `/api/pair/status?id=${requestId}`
    const waiting = await app.inject({ url: statusUrl, headers: devTunnelHeaders() })
    const pending = (await remoteStatus(testApp)).pairing.pending

    await app.inject({
      method: 'POST',
      url: '/api/remote/pairing/approve',
      headers: LOOPBACK_HEADERS,
    })
    const approved = await app.inject({ url: statusUrl, headers: devTunnelHeaders() })
    const again = await app.inject({ url: statusUrl, headers: devTunnelHeaders() })

    expect(wrong.statusCode).toBe(409)
    expect(wrong.json()).toEqual({ ok: false, error: { code: 'wrongCode' } })
    expect(waiting.json()).toEqual({ status: 'waiting' })
    expect(waiting.headers['set-cookie']).toBeUndefined()
    expect(pending).toMatchObject({
      name: 'iPhone',
      ip: '203.0.113.9',
      via: 'devTunnel',
    })
    expect(approved.json()).toEqual({ status: 'approved' })
    expect(approved.headers['cache-control']).toBe('no-store')
    expect(waiting.headers['cache-control']).toBe('no-store')
    const cookie = String(approved.headers['set-cookie'])
    expect(cookie).toMatch(
      /^wd_device=[\w-]+; HttpOnly; Secure; SameSite=Strict; Path=\/; Max-Age=31536000$/,
    )
    expect(again.headers['set-cookie']).toBeUndefined()
    const token = /^wd_device=([^;]+);/.exec(cookie)?.[1] ?? ''
    const me = await app.inject({ url: '/api/me', headers: devTunnelHeaders(token) })
    expect(me.json()).toMatchObject({ mode: 'remote', device: { name: 'iPhone' } })
    expect(JSON.stringify(me.json())).not.toContain('tokenHash')
  })

  it('a remote week read never sniffs', async () => {
    const testApp = await remoteApp()
    const token = await pairDevice(testApp)
    const readWeek = vi.spyOn(testApp.services.timesheet, 'readWeek').mockResolvedValue()
    const payload = { monday: '2026-11-09', allowSniff: true }

    await testApp.app.inject({
      method: 'POST',
      url: '/api/timesheet/week',
      headers: devTunnelHeaders(token),
      payload,
    })
    await testApp.app.inject({
      method: 'POST',
      url: '/api/timesheet/week',
      headers: LOOPBACK_HEADERS,
      payload,
    })

    expect(readWeek.mock.calls).toEqual([
      ['2026-11-09', false],
      ['2026-11-09', true],
    ])
  })

  it('revoking a device closes its event socket', async () => {
    const testApp = await remoteApp()
    const token = await pairDevice(testApp)
    const { id } = (await remoteStatus(testApp)).devices[0] ?? { id: '' }
    const socket = await testApp.app.injectWS('/api/events', { headers: devTunnelHeaders(token) })
    const closed = new Promise<number>((resolve) => {
      socket.on('close', resolve)
    })

    const revoked = await testApp.app.inject({
      method: 'DELETE',
      url: `/api/remote/devices/${id}`,
      headers: LOOPBACK_HEADERS,
    })

    expect(revoked.json<RemoteStatusView>().devices).toEqual([])
    expect(await closed).toBe(1008)
    const after = await testApp.app.inject({ url: '/api/board', headers: devTunnelHeaders(token) })
    expect(after.statusCode).toBe(401)
  })

  it('updating a device changes its name and push, and keeps the socket open', async () => {
    const testApp = await remoteApp()
    const token = await pairDevice(testApp)
    const { id } = (await remoteStatus(testApp)).devices[0] ?? { id: '' }
    const socket = await testApp.app.injectWS('/api/events', { headers: devTunnelHeaders(token) })
    let closed = false
    socket.on('close', () => {
      closed = true
    })

    const updated = await testApp.app.inject({
      method: 'PUT',
      url: `/api/remote/devices/${id}`,
      headers: LOOPBACK_HEADERS,
      payload: { name: 'Pixel', pushEnabled: true },
    })

    expect(updated.json<RemoteStatusView>().devices[0]).toMatchObject({
      name: 'Pixel',
      pushEnabled: true,
    })
    expect(closed).toBe(false)
    const board = await testApp.app.inject({ url: '/api/board', headers: devTunnelHeaders(token) })
    expect(board.statusCode).toBe(200)
    socket.terminate()
  })

  it('a remote write is recorded in the activity log without its body', async () => {
    const testApp = await remoteApp()
    const token = await pairDevice(testApp)

    await testApp.app.inject({
      method: 'POST',
      url: '/api/timesheet/queue',
      headers: devTunnelHeaders(token),
      payload: { date: '2026-11-10', tickets: ['SECRET-42'], minutes: null },
    })

    await vi.waitFor(async () => {
      expect((await remoteStatus(testApp)).activity).toHaveLength(1)
    })
    const [entry] = (await remoteStatus(testApp)).activity
    expect(entry).toMatchObject({
      deviceName: 'iPhone',
      method: 'POST',
      route: '/api/timesheet/queue',
      status: 200,
    })
    const file = readFileSync(join(testApp.dataDir, 'remote-activity.json'), 'utf8')
    expect(file).not.toContain('SECRET-42')
  })

  it('a paired device reads /api/remote, but opening pairing stays on the PC', async () => {
    const testApp = await remoteApp()
    const token = await pairDevice(testApp)

    const reply = await testApp.app.inject({ url: '/api/remote', headers: devTunnelHeaders(token) })
    const pairing = await testApp.app.inject({
      method: 'POST',
      url: '/api/remote/pairing',
      headers: devTunnelHeaders(token),
    })

    expect(reply.statusCode).toBe(200)
    expect(pairing.statusCode).toBe(403)
    expect(pairing.json()).toEqual({ ok: false, error: { code: 'localOnly' } })
  })

  it('turning remote access off closes the device sockets', async () => {
    const testApp = await remoteApp()
    const token = await pairDevice(testApp)
    const remoteSocket = await testApp.app.injectWS('/api/events', {
      headers: devTunnelHeaders(token),
    })
    const localSocket = await testApp.app.injectWS('/api/events', { headers: LOOPBACK_HEADERS })
    const closed = new Promise<number>((resolve) => {
      remoteSocket.on('close', resolve)
    })

    const saved = await testApp.app.inject({
      method: 'PUT',
      url: '/api/settings',
      headers: LOOPBACK_HEADERS,
      payload: { devTunnel: { ...ENABLED_DEV_TUNNEL, enabled: false } },
    })

    expect(saved.statusCode).toBe(200)
    expect(await closed).toBe(1008)
    expect(localSocket.readyState).toBe(localSocket.OPEN)
    localSocket.terminate()
  })

  describe('firewall', () => {
    const VPN: VpnConfig = {
      enabled: true,
      address: '10.20.30.40',
      httpsPort: 8443,
      setupPort: 8444,
      allowedRanges: ['10.20.0.0/16', '10.30.0.0/16'],
    }

    async function firewallApp(vpn?: VpnConfig) {
      const commands: string[] = []
      const testApp = await buildRemoteApp({
        ...(vpn === undefined ? {} : { vpn }),
        openFirewall: (command) => {
          commands.push(command)
          return Promise.resolve({ ok: true })
        },
      })
      openApps.push(testApp.app)
      return { testApp, commands }
    }

    it('firewall builds the rule from the saved vpn config', async () => {
      const { testApp, commands } = await firewallApp(VPN)

      const reply = await testApp.app.inject({
        method: 'POST',
        url: '/api/remote/firewall',
        headers: LOOPBACK_HEADERS,
      })

      expect(reply.statusCode).toBe(200)
      expect(reply.json()).toEqual({ ok: true })
      expect(commands).toHaveLength(1)
      expect(commands[0]).toContain('-LocalPort 8443,8444')
      expect(commands[0]).toContain('-RemoteAddress 10.20.0.0/16,10.30.0.0/16')
    })

    it('firewall without a vpn config answers 409', async () => {
      const { testApp, commands } = await firewallApp()

      const reply = await testApp.app.inject({
        method: 'POST',
        url: '/api/remote/firewall',
        headers: LOOPBACK_HEADERS,
      })

      expect(reply.statusCode).toBe(409)
      expect(reply.json()).toEqual({ ok: false, error: { code: 'remoteDisabled' } })
      expect(commands).toEqual([])
    })

    it('a paired device cannot open the firewall: that stays on the PC', async () => {
      const { testApp, commands } = await firewallApp(VPN)
      const token = await pairDevice(testApp)

      const reply = await testApp.app.inject({
        method: 'POST',
        url: '/api/remote/firewall',
        headers: devTunnelHeaders(token),
      })

      expect(reply.statusCode).toBe(403)
      expect(commands).toEqual([])
    })
  })

  describe('dev tunnel', () => {
    async function devTunnelApp(stdout: string | null) {
      const testApp = await buildRemoteApp({
        devTunnel: null,
        ...(stdout === null
          ? {}
          : {
              devTunnelCli: (path: string): DevTunnelCli => ({
                path,
                run: () => Promise.resolve({ code: 0, stdout, stderr: '' }),
                spawn: () => {
                  throw new Error('a test must not host')
                },
              }),
            }),
      })
      openApps.push(testApp.app)
      return testApp
    }

    function post(testApp: TestApp, action: string) {
      return testApp.app.inject({
        method: 'POST',
        url: `/api/remote/devtunnel/${action}`,
        headers: LOOPBACK_HEADERS,
      })
    }

    it('login and create answer devTunnelCliMissing when the CLI cannot start', async () => {
      const testApp = await devTunnelApp(null)

      const login = await post(testApp, 'login')
      const create = await post(testApp, 'create')

      expect(login.statusCode).toBe(409)
      expect(login.json()).toEqual({ ok: false, error: { code: 'devTunnelCliMissing' } })
      expect(create.json()).toEqual({ ok: false, error: { code: 'devTunnelCliMissing' } })
    })

    it('create while not signed in answers devTunnelNotSignedIn', async () => {
      const testApp = await devTunnelApp('Not logged in.')

      const create = await post(testApp, 'create')

      expect(create.statusCode).toBe(409)
      expect(create.json()).toEqual({ ok: false, error: { code: 'devTunnelNotSignedIn' } })
    })

    it('refresh re-checks the CLI and returns the status with the account', async () => {
      const testApp = await devTunnelApp('Logged in as nam.nguyen@nois.vn using Microsoft.')

      const refreshed = await post(testApp, 'refresh')

      expect(refreshed.json<RemoteStatusView>().devTunnel).toEqual({
        cliFound: true,
        account: 'nam.nguyen@nois.vn',
        login: null,
        tunnel: 'off',
        tunnelDetail: null,
      })
    })
  })
})

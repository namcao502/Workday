import type { FastifyInstance } from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { buildTestApp, LOOPBACK_HEADERS } from '../testing/testApp.js'
import { buildRemoteApp, devTunnelHeaders, pairDevice } from '../testing/remoteTestApp.js'

const openApps: FastifyInstance[] = []

afterEach(async () => {
  await Promise.all(openApps.splice(0).map((app) => app.close()))
})

describe('autopilot routes', () => {
  it('lists the requests and approves one; a bad id or choice is refused', async () => {
    const testApp = await buildTestApp()
    openApps.push(testApp.app)
    const { autopilot, settings } = testApp.services
    await settings.update({ autopilot: { ...settings.view().config.autopilot, paused: true } })
    await autopilot.propose([{ ticketKey: 'MDP-1', action: 'refreshBehind' }])
    const inject = (method: 'GET' | 'POST', url: string) =>
      testApp.app.inject({ method, url, headers: LOOPBACK_HEADERS })

    const view = await inject('GET', '/api/autopilot')
    expect(view.json()).toMatchObject({ requests: [{ id: 1, ticketKey: 'MDP-1' }] })
    expect((await inject('POST', '/api/autopilot/requests/x/approve')).statusCode).toBe(400)
    expect((await inject('POST', '/api/autopilot/requests/1/merge')).statusCode).toBe(404)
    expect((await inject('POST', '/api/autopilot/requests/9/skip')).statusCode).toBe(404)

    const approved = await inject('POST', '/api/autopilot/requests/1/approve')
    expect(approved.statusCode).toBe(200)
    expect(approved.json()).toMatchObject({
      requests: [],
      log: [{ decision: 'approved' }, { decision: 'asked' }],
    })
  })

  it('a paired phone may skip a request', async () => {
    const remote = await buildRemoteApp()
    openApps.push(remote.app)
    const device = await pairDevice(remote)
    const { autopilot, settings } = remote.services
    await settings.update({ autopilot: { ...settings.view().config.autopilot, paused: true } })
    await autopilot.propose([{ ticketKey: 'MDP-1', action: 'refreshBehind' }])

    const reply = await remote.app.inject({
      method: 'POST',
      url: '/api/autopilot/requests/1/skip',
      headers: devTunnelHeaders(device),
    })

    expect(reply.statusCode).toBe(200)
    expect(autopilot.view().requests).toEqual([])
  })
})

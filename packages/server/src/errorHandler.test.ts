import Fastify from 'fastify'
import { expect, it, vi } from 'vitest'
import { registerErrorHandler } from './errorHandler.js'

it('a route that throws answers a bare 500 and logs the method, route and error', async () => {
  const log = vi.fn()
  const app = Fastify()
  registerErrorHandler(app, log)
  const boom = new Error('ENOENT: C:\\secret\\path')
  app.post('/api/things/:id', () => {
    throw boom
  })
  const response = await app.inject({
    method: 'POST',
    url: '/api/things/7',
    payload: { token: 'x' },
  })
  expect(response.statusCode).toBe(500)
  expect(response.json()).toEqual({ ok: false, error: { code: 'serverError' } })
  expect(response.body).not.toContain('secret')
  expect(log).toHaveBeenCalledWith('POST /api/things/:id failed', boom)
  await app.close()
})

it('a client error keeps its status and message and is not logged', async () => {
  const log = vi.fn()
  const app = Fastify()
  registerErrorHandler(app, log)
  app.post('/api/things', () => ({ ok: true }))
  const response = await app.inject({
    method: 'POST',
    url: '/api/things',
    headers: { 'content-type': 'application/json' },
    payload: '{not json',
  })
  expect(response.statusCode).toBe(400)
  expect(log).not.toHaveBeenCalled()
  await app.close()
})

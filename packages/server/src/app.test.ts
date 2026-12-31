import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { brotliCompressSync, brotliDecompressSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildTestApp, LOOPBACK_HEADERS, TEST_PORT as PORT } from './testing/testApp.js'
const INDEX_HTML = '<!doctype html><title>Workmate</title>'

const openApps: FastifyInstance[] = []

async function buildApp(withClient: boolean): Promise<FastifyInstance> {
  let clientDist: string | undefined
  if (withClient) {
    clientDist = mkdtempSync(join(tmpdir(), 'workmate-client-'))
    writeFileSync(join(clientDist, 'index.html'), INDEX_HTML)
  }
  const { app } = await buildTestApp(clientDist === undefined ? {} : { clientDist })
  openApps.push(app)
  return app
}

afterEach(async () => {
  await Promise.all(openApps.splice(0).map((app) => app.close()))
})

describe('createApp', () => {
  it('health returns ok and the version', async () => {
    const app = await buildApp(false)
    const response = await app.inject({ url: '/api/health', headers: LOOPBACK_HEADERS })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({ ok: true, version: '9.9.9', outdated: false })
  })

  it('version says which build runs and what is newer', async () => {
    const app = await buildApp(false)
    const response = await app.inject({ url: '/api/version', headers: LOOPBACK_HEADERS })
    expect(response.json()).toEqual({
      version: '9.9.9',
      builtAt: null,
      outdated: false,
      source: null,
    })
  })

  it('an unknown non-api route returns index.html when the client build exists', async () => {
    const app = await buildApp(true)
    const response = await app.inject({ url: '/board/today', headers: LOOPBACK_HEADERS })
    expect(response.statusCode).toBe(200)
    expect(response.headers['content-type']).toContain('text/html')
    expect(response.body).toBe(INDEX_HTML)
  })

  it('sw.js and offline.html are served, not index.html', async () => {
    const clientDist = mkdtempSync(join(tmpdir(), 'workmate-client-'))
    writeFileSync(join(clientDist, 'index.html'), INDEX_HTML)
    writeFileSync(join(clientDist, 'sw.js'), '// sw')
    writeFileSync(join(clientDist, 'offline.html'), '<title>Offline</title>')
    const { app } = await buildTestApp({ clientDist })
    openApps.push(app)
    const worker = await app.inject({ url: '/sw.js', headers: LOOPBACK_HEADERS })
    expect(worker.statusCode).toBe(200)
    expect(worker.body).toBe('// sw')
    expect(worker.headers['cache-control']).toBe('no-cache')
    const offline = await app.inject({ url: '/offline.html', headers: LOOPBACK_HEADERS })
    expect(offline.body).toBe('<title>Offline</title>')
  })

  it('hashed assets are cached for good and sent compressed when the browser accepts it', async () => {
    const script = 'console.log("workmate")'
    const clientDist = mkdtempSync(join(tmpdir(), 'workmate-client-'))
    writeFileSync(join(clientDist, 'index.html'), INDEX_HTML)
    mkdirSync(join(clientDist, 'assets'))
    writeFileSync(join(clientDist, 'assets', 'index-abc.js'), script)
    writeFileSync(join(clientDist, 'assets', 'index-abc.js.br'), brotliCompressSync(script))
    const { app } = await buildTestApp({ clientDist })
    openApps.push(app)
    const get = (url: string, encoding: string) =>
      app.inject({ url, headers: { ...LOOPBACK_HEADERS, 'accept-encoding': encoding } })

    const compressed = await get('/assets/index-abc.js', 'gzip, deflate, br')
    expect(compressed.headers['content-encoding']).toBe('br')
    expect(compressed.headers['content-type']).toContain('javascript')
    expect(compressed.headers['cache-control']).toBe('public, max-age=31536000, immutable')
    expect(brotliDecompressSync(compressed.rawPayload).toString()).toBe(script)

    const plain = await get('/assets/index-abc.js', 'identity')
    expect(plain.headers['content-encoding']).toBeUndefined()
    expect(plain.headers['cache-control']).toBe('public, max-age=31536000, immutable')
    expect(plain.body).toBe(script)

    // The page names the current assets, and stands in for one a newer build removed: neither may be kept.
    for (const url of ['/', '/assets/index-old.js']) {
      const page = await get(url, 'gzip, deflate, br')
      expect(page.body).toBe(INDEX_HTML)
      expect(page.headers['cache-control']).toBe('public, max-age=0')
    }
  })

  it('every response forbids framing and MIME sniffing, the page and the api alike', async () => {
    const app = await buildApp(true)
    for (const url of ['/', '/board/today', '/api/health', '/api/nope']) {
      const response = await app.inject({ url, headers: LOOPBACK_HEADERS })
      expect(response.headers['x-frame-options']).toBe('DENY')
      expect(response.headers['content-security-policy']).toBe("frame-ancestors 'none'")
      expect(response.headers['x-content-type-options']).toBe('nosniff')
    }
  })

  it('a refused request carries the framing headers too', async () => {
    const app = await buildApp(true)
    const response = await app.inject({ url: '/', headers: { host: 'evil.example' } })
    expect(response.statusCode).toBe(403)
    expect(response.headers['x-frame-options']).toBe('DENY')
  })

  it('an unknown api route returns a JSON 404, never index.html', async () => {
    const app = await buildApp(true)
    const response = await app.inject({ url: '/api/nope', headers: LOOPBACK_HEADERS })
    expect(response.statusCode).toBe(404)
    expect(response.headers['content-type']).toContain('application/json')
    expect(response.body).not.toContain('<title>')
  })

  it('a request with a foreign Host header gets 403', async () => {
    const app = await buildApp(false)
    const response = await app.inject({
      url: '/api/health',
      headers: { host: 'evil.example:4870' },
    })
    expect(response.statusCode).toBe(403)
  })

  it('a write from a foreign Origin gets 403, a loopback or missing Origin passes', async () => {
    const app = await buildApp(false)
    const post = (origin: string | undefined): Promise<number> =>
      app
        .inject({
          method: 'POST',
          url: '/api/notices/read-all',
          headers: origin === undefined ? LOOPBACK_HEADERS : { ...LOOPBACK_HEADERS, origin },
        })
        .then((response) => response.statusCode)
    expect(await post('https://evil.example')).toBe(403)
    expect(await post('null')).toBe(403)
    expect(await post(`http://127.0.0.1:${String(PORT)}`)).not.toBe(403)
    expect(await post(undefined)).not.toBe(403)
  })

  it('a read from a foreign Origin still passes, like a link or an image', async () => {
    const app = await buildApp(false)
    const response = await app.inject({
      url: '/api/health',
      headers: { ...LOOPBACK_HEADERS, origin: 'https://evil.example' },
    })
    expect(response.statusCode).toBe(200)
  })

  it('the events socket rejects a foreign Origin', async () => {
    const app = await buildApp(false)
    await expect(
      app.injectWS('/api/events', {
        headers: { ...LOOPBACK_HEADERS, origin: 'http://evil.example' },
      }),
    ).rejects.toThrow()
  })

  it('a loopback Host with x-forwarded-for is refused (a default-mode dev tunnel)', async () => {
    const app = await buildApp(false)

    const settings = await app.inject({
      url: '/api/settings',
      headers: { ...LOOPBACK_HEADERS, 'x-forwarded-for': '203.0.113.9' },
    })
    const health = await app.inject({
      url: '/api/health',
      headers: { ...LOOPBACK_HEADERS, 'x-forwarded-host': 'abc-4870.asse.devtunnels.ms' },
    })

    for (const reply of [settings, health]) {
      expect(reply.statusCode).toBe(403)
      expect(reply.json()).toEqual({ ok: false, error: { code: 'forbidden' } })
    }
  })

  it('a devtunnels.ms Host that is not configured gets 403 Forbidden host', async () => {
    const app = await buildApp(false)

    const reply = await app.inject({
      url: '/api/health',
      headers: { host: 'other-4870.asse.devtunnels.ms', 'x-forwarded-for': '203.0.113.9' },
    })

    expect(reply.statusCode).toBe(403)
    expect(reply.json()).toEqual({ error: 'Forbidden host' })
  })

  it('the events socket accepts a loopback Origin', async () => {
    const app = await buildApp(false)
    const socket = await app.injectWS('/api/events', {
      headers: { ...LOOPBACK_HEADERS, origin: `http://127.0.0.1:${String(PORT)}` },
    })
    socket.terminate()
  })
})

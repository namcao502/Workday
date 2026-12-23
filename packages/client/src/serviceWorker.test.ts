import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'

type Listener = (event: Record<string, unknown>) => void

// Runs public/sw.js against a fake worker scope and returns its listeners.
function loadWorker(fetchMock: ReturnType<typeof vi.fn>, openWindow: ReturnType<typeof vi.fn>) {
  const listeners = new Map<string, Listener>()
  const scope = {
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    location: { origin: 'https://pc.example' },
    clients: { matchAll: () => Promise.resolve([]), openWindow },
    registration: { showNotification: vi.fn(() => Promise.resolve()) },
  }
  const source = readFileSync(join(import.meta.dirname, '..', 'public', 'sw.js'), 'utf8')
  // The worker is plain JS, run here in a fake scope.
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const run = new Function('self', 'caches', 'fetch', source) as (...args: unknown[]) => void
  run(scope, {}, fetchMock)
  return { listeners, scope }
}

function click(listeners: Map<string, Listener>, action: string): Promise<unknown> {
  let done: Promise<unknown> = Promise.resolve()
  listeners.get('notificationclick')?.({
    action,
    notification: {
      close: () => undefined,
      data: {
        url: '/#/tickets?agent=1',
        actions: [
          { action: 'approve', title: 'Approve', path: '/api/autopilot/requests/3/approve' },
          {
            action: 'allow',
            title: 'Allow once',
            path: '/api/workspace/sessions/A-1/requests/c1',
            body: { kind: 'allow', always: false },
          },
        ],
      },
    },
    waitUntil: (work: Promise<unknown>) => {
      done = work
    },
  })
  return done
}

it('a button answers with a POST and opens nothing; a failed answer opens the app', async () => {
  const fetchMock = vi.fn(() => Promise.resolve({ ok: true }))
  const openWindow = vi.fn(() => Promise.resolve())
  const { listeners } = loadWorker(fetchMock, openWindow)

  await click(listeners, 'approve')
  expect(fetchMock).toHaveBeenCalledWith('/api/autopilot/requests/3/approve', {
    method: 'POST',
    credentials: 'same-origin',
  })
  expect(openWindow).not.toHaveBeenCalled()

  fetchMock.mockImplementation(() => Promise.resolve({ ok: false }))
  await click(listeners, 'approve')
  expect(openWindow).toHaveBeenCalledWith('/#/tickets?agent=1')
})

it('a button with a body sends it as JSON', async () => {
  const fetchMock = vi.fn(() => Promise.resolve({ ok: true }))
  const { listeners } = loadWorker(fetchMock, vi.fn())

  await click(listeners, 'allow')

  expect(fetchMock).toHaveBeenCalledWith('/api/workspace/sessions/A-1/requests/c1', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: '{"kind":"allow","always":false}',
  })
})

it('a tap on the notification itself opens its link', async () => {
  const fetchMock = vi.fn()
  const openWindow = vi.fn(() => Promise.resolve())
  const { listeners } = loadWorker(fetchMock, openWindow)

  await click(listeners, '')

  expect(fetchMock).not.toHaveBeenCalled()
  expect(openWindow).toHaveBeenCalledWith('/#/tickets?agent=1')
})

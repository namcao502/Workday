import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { jsonResponse, stubFetch } from '../testSupport.js'
import { CrashScreen } from './CrashScreen.js'

const OUTDATED_TITLE = 'The server is still on the old version'

function show(health: unknown): void {
  stubFetch(() => jsonResponse(health))
  render(<CrashScreen error={new TypeError('no deploys')} onRetry={vi.fn()} />)
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  delete window.__workmateDesktop
  delete window.chrome
})

it('names the error, and blames no version when the server is current', async () => {
  show({ ok: true, version: '1.0.0', outdated: false })
  expect(screen.getByText('TypeError: no deploys')).toBeInTheDocument()
  await vi.waitFor(() => {
    expect(fetch).toHaveBeenCalled()
  })
  expect(await screen.findByText('Something went wrong')).toBeInTheDocument()
  expect(screen.queryByText(OUTDATED_TITLE)).toBeNull()
})

it.each([{ outdated: true }, {}])('says the server is the old one: %j', async (extra) => {
  show({ ok: true, version: '1.0.0', ...extra })
  expect(await screen.findByText(OUTDATED_TITLE)).toBeInTheDocument()
  // Only the desktop shell can restart it.
  expect(screen.queryByRole('button', { name: 'Restart server' })).toBeNull()
})

it('restarts the outdated server from the desktop shell', async () => {
  const postMessage = vi.fn()
  window.__workmateDesktop = true
  window.chrome = {
    webview: { postMessage, addEventListener: vi.fn(), removeEventListener: vi.fn() },
  }
  show({ ok: true, outdated: true })
  fireEvent.click(await screen.findByRole('button', { name: 'Restart server' }))
  expect(postMessage).toHaveBeenCalledWith({ type: 'server', action: 'restart' })
})

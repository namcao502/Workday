import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { App } from './App.js'
import {
  jsonResponse,
  remoteDevice,
  settingsView,
  stubFetch,
  stubMatchMedia,
} from './testSupport.js'

afterEach(() => {
  // Unmount before the stubs go: on a slow runner a lazy page can still mount and read matchMedia.
  cleanup()
  vi.unstubAllGlobals()
})

it('sets the theme and shows the default page once the settings load', async () => {
  stubMatchMedia(false)
  stubFetch((url) =>
    url === '/api/me'
      ? jsonResponse({ mode: 'local' })
      : jsonResponse(settingsView({ config: { ...settingsView().config, theme: 'light' } })),
  )
  render(
    <App
      socketFactory={() => ({ onopen: null, onmessage: null, onclose: null, close: vi.fn() })}
    />,
  )
  expect(await screen.findByRole('heading', { name: 'Tickets' })).toBeInTheDocument()
  expect(document.documentElement.dataset['theme']).toBe('light')
})

it('remembers the theme so index.html can apply it before the settings load', async () => {
  localStorage.removeItem('workmate.theme')
  stubMatchMedia(false)
  stubFetch((url) =>
    url === '/api/me'
      ? jsonResponse({ mode: 'local' })
      : jsonResponse(settingsView({ config: { ...settingsView().config, theme: 'light' } })),
  )
  render(
    <App
      socketFactory={() => ({ onopen: null, onmessage: null, onclose: null, close: vi.fn() })}
    />,
  )
  expect(await screen.findByRole('heading', { name: 'Tickets' })).toBeInTheDocument()
  expect(localStorage.getItem('workmate.theme')).toBe('light')
})

const noSocket = () => ({ onopen: null, onmessage: null, onclose: null, close: vi.fn() })

it('a 401 notPaired from any call shows the pair page', async () => {
  stubMatchMedia(false)
  stubFetch((url) =>
    url === '/api/me'
      ? jsonResponse({ mode: 'remote', device: remoteDevice() })
      : jsonResponse({ ok: false, error: { code: 'notPaired' } }, 401),
  )
  render(<App socketFactory={noSocket} />)
  expect(await screen.findByRole('button', { name: 'Pair' })).toBeInTheDocument()
})

it('an unpaired device sees the pair page before the settings are asked for', async () => {
  stubMatchMedia(false)
  const fetchMock = stubFetch(() => jsonResponse({ mode: 'unpaired' }))
  render(<App socketFactory={noSocket} />)
  expect(await screen.findByRole('button', { name: 'Pair' })).toBeInTheDocument()
  expect(fetchMock.mock.calls.some(([url]) => url === '/api/settings')).toBe(false)
})

it('the pair page is not wrapped in .legacy-page', async () => {
  stubMatchMedia(false)
  stubFetch(() => jsonResponse({ mode: 'unpaired' }))
  render(<App socketFactory={noSocket} />)
  const pair = await screen.findByRole('button', { name: 'Pair' })
  expect(pair.closest('.legacy-page')).toBeNull()
})

it('remoteDisabled shows one line instead of the app', async () => {
  stubMatchMedia(false)
  stubFetch(() => jsonResponse({ ok: false, error: { code: 'remoteDisabled' } }, 403))
  render(<App socketFactory={noSocket} />)
  expect(await screen.findByText('Remote access is turned off')).toBeInTheDocument()
})

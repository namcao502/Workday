import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { DevTunnelConfig, DevTunnelStatusView, RemoteStatusView } from '@workday/core'
import { afterEach, expect, it, vi } from 'vitest'
import { errorText } from '../errors.js'
import {
  jsonResponse,
  renderWithQuery,
  sentJson,
  settingsView,
  stubFetch,
  type FetchMock,
} from '../testSupport.js'
import { DevTunnelSection } from './DevTunnelSection.js'

const READY: DevTunnelStatusView = {
  cliFound: true,
  account: 'me@example.com',
  login: null,
  tunnel: 'off',
  tunnelDetail: null,
}

const TUNNEL: DevTunnelConfig = {
  enabled: true,
  tunnelId: 'abc123x.asse',
  publicHost: 'abc123x-4870.asse.devtunnels.ms',
  cliPath: null,
}

function status(devTunnel: DevTunnelStatusView): RemoteStatusView {
  return {
    tunnel: 'off',
    tunnelDetail: null,
    devices: [],
    pairing: { code: null, expiresAt: null, pending: null },
    activity: [],
    vapidPublicKey: null,
    vpn: {
      server: 'off',
      serverDetail: null,
      addresses: [],
      httpsUrl: null,
      setupUrl: null,
      caFingerprint: null,
    },
    devTunnel,
  }
}

function withTunnel(devTunnel: DevTunnelConfig | null): ReturnType<typeof settingsView> {
  const base = settingsView()
  return { ...base, config: { ...base.config, devTunnel } }
}

function calledWith(fetchMock: FetchMock, url: string, method: string): boolean {
  return fetchMock.mock.calls.some(([u, init]) => u === url && init?.method === method)
}

vi.mock('qrcode', () => {
  const toDataURL = vi.fn(() => Promise.resolve('data:image/png;base64,QR'))
  return { default: { toDataURL } }
})

afterEach(() => {
  vi.unstubAllGlobals()
})

it('without the CLI it shows the install hint and no Create tunnel button', async () => {
  stubFetch(() => jsonResponse(status({ ...READY, cliFound: false, account: null })))
  renderWithQuery(<DevTunnelSection settings={withTunnel(null)} />)
  expect(await screen.findByText(/winget install Microsoft\.devtunnel/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Check again' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Create tunnel' })).not.toBeInTheDocument()
})

it('Sign in posts the login route and shows the code and link when the status has them', async () => {
  let current = status({ ...READY, account: null })
  const fetchMock = stubFetch((url, init) => {
    if (url === '/api/remote/devtunnel/login' && init?.method === 'POST') {
      current = status({
        ...READY,
        account: null,
        login: { code: 'ABCD-EFGH', url: 'https://microsoft.com/devicelogin' },
      })
    }
    return jsonResponse(current)
  })
  renderWithQuery(<DevTunnelSection settings={withTunnel(null)} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Sign in' }))
  expect(await screen.findByText('ABCD-EFGH')).toBeInTheDocument()
  expect(screen.getByRole('link')).toHaveAttribute('href', 'https://microsoft.com/devicelogin')
  expect(calledWith(fetchMock, '/api/remote/devtunnel/login', 'POST')).toBe(true)
})

it('Create tunnel creates one and saves it through the settings', async () => {
  const fetchMock = stubFetch((url, init) => {
    if (url === '/api/remote/devtunnel/create') {
      return jsonResponse({ tunnelId: TUNNEL.tunnelId, publicHost: TUNNEL.publicHost })
    }
    if (url === '/api/settings' && init?.method === 'PUT') {
      return jsonResponse(withTunnel(TUNNEL))
    }
    return jsonResponse(status(READY))
  })
  renderWithQuery(<DevTunnelSection settings={withTunnel(null)} />)
  expect(await screen.findByText(/me@example\.com/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Create tunnel' }))
  await waitFor(() => {
    expect(calledWith(fetchMock, '/api/settings', 'PUT')).toBe(true)
  })
  expect(sentJson(fetchMock)['devTunnel']).toEqual(TUNNEL)
})

it('with a tunnel the switch saves enabled false', async () => {
  const fetchMock = stubFetch((url, init) =>
    url === '/api/settings' && init?.method === 'PUT'
      ? jsonResponse(withTunnel({ ...TUNNEL, enabled: false }))
      : jsonResponse(status({ ...READY, tunnel: 'running' })),
  )
  renderWithQuery(<DevTunnelSection settings={withTunnel(TUNNEL)} />)
  expect(await screen.findByText(/abc123x-4870\.asse\.devtunnels\.ms/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('switch'))
  await waitFor(() => {
    expect(calledWith(fetchMock, '/api/settings', 'PUT')).toBe(true)
  })
  expect(sentJson(fetchMock)['devTunnel']).toEqual({ ...TUNNEL, enabled: false })
})

it('a failed tunnel shows its detail', async () => {
  stubFetch(() =>
    jsonResponse(status({ ...READY, tunnel: 'failed', tunnelDetail: 'host blew up' })),
  )
  renderWithQuery(<DevTunnelSection settings={withTunnel(TUNNEL)} />)
  expect(await screen.findByText(/host blew up/)).toBeInTheDocument()
})

it('Recreate asks first, then creates and saves the new tunnel', async () => {
  const fetchMock = stubFetch((url, init) => {
    if (url === '/api/remote/devtunnel/create') {
      return jsonResponse({ tunnelId: 'new1.asse', publicHost: 'new1-4870.asse.devtunnels.ms' })
    }
    if (url === '/api/settings' && init?.method === 'PUT') {
      return jsonResponse(withTunnel(TUNNEL))
    }
    return jsonResponse(status(READY))
  })
  renderWithQuery(<DevTunnelSection settings={withTunnel(TUNNEL)} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Recreate' }))
  expect(calledWith(fetchMock, '/api/remote/devtunnel/create', 'POST')).toBe(false)
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Recreate' }))
  await waitFor(() => {
    expect(calledWith(fetchMock, '/api/settings', 'PUT')).toBe(true)
  })
  expect(sentJson(fetchMock)['devTunnel']).toEqual({
    enabled: true,
    tunnelId: 'new1.asse',
    publicHost: 'new1-4870.asse.devtunnels.ms',
    cliPath: null,
  })
})

it('the create failure code has a translated sentence', () => {
  expect(errorText({ code: 'devTunnelCreateFailed' })).toBe('The tunnel could not be created')
})

it('with the tunnel on, a QR of its public URL lets the phone open it', async () => {
  stubFetch(() => jsonResponse(status({ ...READY, tunnel: 'running' })))
  renderWithQuery(<DevTunnelSection settings={withTunnel(TUNNEL)} />)
  const image = await screen.findByRole('img', { name: 'https://abc123x-4870.asse.devtunnels.ms' })
  expect(image).toHaveAttribute('src', 'data:image/png;base64,QR')
})

it('with the tunnel off, there is no QR', async () => {
  stubFetch(() => jsonResponse(status(READY)))
  renderWithQuery(<DevTunnelSection settings={withTunnel({ ...TUNNEL, enabled: false })} />)
  expect(await screen.findByText('https://abc123x-4870.asse.devtunnels.ms')).toBeInTheDocument()
  expect(screen.queryByRole('img')).not.toBeInTheDocument()
})

it('with a tunnel saved but the CLI signed out, Sign in shows beside the tunnel', async () => {
  const fetchMock = stubFetch(() =>
    jsonResponse(
      status({ ...READY, account: null, tunnel: 'failed', tunnelDetail: 'Unauthorized' }),
    ),
  )
  renderWithQuery(<DevTunnelSection settings={withTunnel(TUNNEL)} />)

  fireEvent.click(await screen.findByRole('button', { name: 'Sign in' }))

  expect(screen.getByText('https://abc123x-4870.asse.devtunnels.ms')).toBeInTheDocument()
  await waitFor(() => {
    expect(calledWith(fetchMock, '/api/remote/devtunnel/login', 'POST')).toBe(true)
  })
})

import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import type {
  PairingView,
  RemoteConfig,
  RemoteDevice,
  RemoteStatusView,
  VpnConfig,
  VpnStatusView,
} from '@workday/core'
import { afterEach, expect, it, vi } from 'vitest'
import {
  jsonResponse,
  remoteDevice,
  renderRemote,
  renderWithQuery,
  sentJson,
  settingsView,
  stubFetch,
} from '../testSupport.js'
import { CloudflareSection } from './CloudflareSection.js'
import { RemoteSection } from './RemoteSection.js'
import { VpnSection } from './VpnSection.js'

const CONFIG: RemoteConfig = {
  enabled: true,
  publicHost: 'workday.example.com',
  accessTeamDomain: 'myteam.cloudflareaccess.com',
  accessAud: 'aud-1',
  cloudflaredPath: null,
}

vi.mock('qrcode', () => {
  const toDataURL = vi.fn(() => Promise.resolve('data:image/png;base64,QR'))
  return { default: { toDataURL }, toDataURL }
})

const VPN: VpnConfig = {
  enabled: true,
  address: '10.20.30.40',
  httpsPort: 8443,
  setupPort: 8444,
  allowedRanges: ['10.20.0.0/16'],
}

const CLOSED: PairingView = { code: null, expiresAt: null, pending: null }

const VPN_OFF: VpnStatusView = {
  server: 'off',
  serverDetail: null,
  addresses: [],
  httpsUrl: null,
  setupUrl: null,
  caFingerprint: null,
}

function status(
  devices: readonly RemoteDevice[] = [],
  pairing: PairingView = CLOSED,
  vpn: VpnStatusView = VPN_OFF,
): RemoteStatusView {
  return {
    tunnel: 'running',
    tunnelDetail: null,
    devices,
    pairing,
    activity: [],
    vapidPublicKey: null,
    vpn,
    devTunnel: { cliFound: true, account: null, login: null, tunnel: 'off', tunnelDetail: null },
  }
}

function configured(): ReturnType<typeof settingsView> {
  const base = settingsView()
  return { ...base, config: { ...base.config, remote: CONFIG } }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

it('Cloudflare Save sends only the remote block and leaves out an untouched tunnel token', async () => {
  const fetchMock = stubFetch((url, init) =>
    init?.method === 'PUT' ? jsonResponse(configured()) : jsonResponse(status()),
  )
  renderWithQuery(<CloudflareSection settings={configured()} />)
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/settings',
      expect.objectContaining({ method: 'PUT' }),
    )
  })
  const body = sentJson(fetchMock)
  expect(body).not.toHaveProperty('tunnelToken')
  expect(body).not.toHaveProperty('vpn')
  expect(body['remote']).toEqual(CONFIG)
})

it('Pair a device shows the code and approves the waiting request', async () => {
  const open: PairingView = {
    code: 'ABC234',
    expiresAt: new Date(Date.now() + 300_000).toISOString(),
    pending: {
      name: 'My phone',
      email: 'me@example.com',
      ip: '1.2.3.4',
      via: 'cloudflare',
      at: new Date().toISOString(),
    },
  }
  let current = status()
  const fetchMock = stubFetch((url, init) => {
    if (url === '/api/remote/pairing' && init?.method === 'POST') {
      current = status([], open)
      return jsonResponse(open)
    }
    if (url === '/api/remote/pairing/approve') {
      current = status([remoteDevice({ name: 'My phone' })])
      return jsonResponse(current)
    }
    return jsonResponse(current)
  })
  renderWithQuery(<RemoteSection settings={configured()} via="cloudflare" />)
  fireEvent.click(await screen.findByRole('button', { name: 'Pair a device' }))
  expect(await screen.findByText('ABC234')).toBeInTheDocument()
  expect(screen.getByText(/My phone/)).toBeInTheDocument()
  expect(screen.getByText(/1\.2\.3\.4/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/remote/pairing/approve',
      expect.objectContaining({ method: 'POST' }),
    )
  })
})

it('turning push on for a device sends only pushEnabled', async () => {
  const device = remoteDevice({ hasPushSubscription: true })
  const fetchMock = stubFetch(() => jsonResponse(status([device])))
  renderWithQuery(<RemoteSection settings={configured()} via="vpn" />)
  fireEvent.click(await screen.findByRole('switch'))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/remote/devices/d1',
      expect.objectContaining({ method: 'PUT' }),
    )
  })
  expect(sentJson(fetchMock)).toEqual({ pushEnabled: true })
})

it('Revoke asks before removing the device', async () => {
  const device = remoteDevice()
  const fetchMock = stubFetch((url, init) =>
    init?.method === 'DELETE' ? jsonResponse(status()) : jsonResponse(status([device])),
  )
  renderWithQuery(<RemoteSection settings={configured()} via="vpn" />)
  fireEvent.click(await screen.findByRole('button', { name: 'Revoke' }))
  expect(fetchMock).not.toHaveBeenCalledWith(
    '/api/remote/devices/d1',
    expect.objectContaining({ method: 'DELETE' }),
  )
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Revoke' }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/remote/devices/d1',
      expect.objectContaining({ method: 'DELETE' }),
    )
  })
})

it('a remote device sees the remote access sections like the PC', async () => {
  stubFetch(() => jsonResponse(status()))
  renderRemote(
    <>
      <VpnSection settings={configured()} />
      <CloudflareSection settings={configured()} />
      <RemoteSection settings={configured()} via="cloudflare" />
    </>,
  )
  expect(await screen.findByRole('heading', { name: 'Cloudflare' })).toBeInTheDocument()
})

it('VPN and Cloudflare are separate cards, each with its own Save', () => {
  stubFetch(() => jsonResponse(status()))
  renderWithQuery(
    <>
      <VpnSection settings={withVpn()} />
      <CloudflareSection settings={withVpn()} />
    </>,
  )
  for (const name of ['VPN access', 'Cloudflare']) {
    const card = screen.getByRole('heading', { name }).closest('.card')
    expect(card).not.toBeNull()
    expect(within(card as HTMLElement).getAllByRole('button', { name: 'Save' })).toHaveLength(1)
  }
})

function withVpn(): ReturnType<typeof settingsView> {
  const base = configured()
  return { ...base, config: { ...base.config, vpn: VPN } }
}

it('VPN Save sends only the vpn block', async () => {
  const fetchMock = stubFetch((url, init) =>
    init?.method === 'PUT' ? jsonResponse(withVpn()) : jsonResponse(status()),
  )
  renderWithQuery(<VpnSection settings={withVpn()} />)
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/settings',
      expect.objectContaining({ method: 'PUT' }),
    )
  })
  const body = sentJson(fetchMock)
  expect(body['vpn']).toEqual(VPN)
  expect(body).not.toHaveProperty('remote')
  expect(body).not.toHaveProperty('tunnelToken')
})

it('a bad range blocks Save and shows why', () => {
  const fetchMock = stubFetch(() => jsonResponse(status()))
  const base = withVpn()
  const bad = { ...VPN, allowedRanges: ['10.20.0.0/99'] }
  renderWithQuery(<VpnSection settings={{ ...base, config: { ...base.config, vpn: bad } }} />)
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(screen.getByRole('alert')).toHaveTextContent('10.20.0.0/99')
  expect(fetchMock).not.toHaveBeenCalledWith(
    '/api/settings',
    expect.objectContaining({ method: 'PUT' }),
  )
})

it('the firewall button reports a cancelled prompt', async () => {
  const fetchMock = stubFetch((url) =>
    url === '/api/remote/firewall'
      ? jsonResponse({ ok: false, error: { code: 'firewallCancelled' } }, 409)
      : jsonResponse(status()),
  )
  renderWithQuery(<VpnSection settings={withVpn()} />)
  fireEvent.click(screen.getByRole('button', { name: 'Open firewall' }))
  expect(await screen.findByText('Cancelled')).toBeInTheDocument()
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/remote/firewall',
    expect.objectContaining({ method: 'POST' }),
  )
})

it('the pairing card shows the setup QR and link while pairing is open and vpn runs', async () => {
  const running: VpnStatusView = {
    ...VPN_OFF,
    server: 'running',
    httpsUrl: 'https://10.20.30.40:8443',
    setupUrl: 'http://10.20.30.40:8444/setup',
    caFingerprint: 'AB:CD',
  }
  const open: PairingView = {
    code: 'ABC234',
    expiresAt: new Date(Date.now() + 300_000).toISOString(),
    pending: null,
  }
  stubFetch(() => jsonResponse(status([], open, running)))
  renderWithQuery(<RemoteSection settings={withVpn()} via="vpn" />)
  const image = await screen.findByAltText('http://10.20.30.40:8444/setup')
  expect(image).toHaveAttribute('src', 'data:image/png;base64,QR')
  expect(screen.getAllByText('http://10.20.30.40:8444/setup').length).not.toBe(0)
  expect(screen.getAllByText(/https:\/\/10\.20\.30\.40:8443/).length).not.toBe(0)
})

it('with Cloudflare off and Dev Tunnels running, the pairing link is the tunnel host', async () => {
  const open: PairingView = {
    code: 'ABC234',
    expiresAt: new Date(Date.now() + 300_000).toISOString(),
    pending: null,
  }
  const base = status([], open)
  stubFetch(() =>
    jsonResponse({
      ...base,
      devTunnel: { ...base.devTunnel, account: 'me@example.com', tunnel: 'running' },
    }),
  )
  const view = settingsView()
  const devTunnel = {
    enabled: true,
    tunnelId: 'abc123x.asse',
    publicHost: 'abc123x-4870.asse.devtunnels.ms',
    cliPath: null,
  }
  renderWithQuery(
    <RemoteSection settings={{ ...view, config: { ...view.config, devTunnel } }} via="devTunnel" />,
  )
  expect(await screen.findByRole('button', { name: /abc123x-4870/ })).toHaveTextContent(
    'https://abc123x-4870.asse.devtunnels.ms',
  )
  expect(screen.getByRole('button', { name: 'Pair a device' })).toBeEnabled()
})

it('with only vpn running, Pair a device opens pairing and the closed setup page shows no QR', async () => {
  const running: VpnStatusView = {
    ...VPN_OFF,
    server: 'running',
    httpsUrl: 'https://10.20.30.40:8443',
    setupUrl: 'http://10.20.30.40:8444/setup',
    caFingerprint: 'AB:CD',
  }
  const open: PairingView = {
    code: 'ABC234',
    expiresAt: new Date(Date.now() + 300_000).toISOString(),
    pending: null,
  }
  let current = status([], CLOSED, running)
  const fetchMock = stubFetch((url, init) => {
    if (url === '/api/remote/pairing' && init?.method === 'POST') {
      current = status([], open, running)
      return jsonResponse(open)
    }
    return jsonResponse(current)
  })
  renderWithQuery(<RemoteSection settings={withVpn()} via="vpn" />)
  const button = await screen.findByRole('button', { name: 'Pair a device' })
  expect(screen.queryByAltText('http://10.20.30.40:8444/setup')).not.toBeInTheDocument()

  fireEvent.click(button)

  expect(await screen.findByText('ABC234')).toBeInTheDocument()
  expect(await screen.findByAltText('http://10.20.30.40:8444/setup')).toBeInTheDocument()
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/remote/pairing',
    expect.objectContaining({ method: 'POST' }),
  )
})

const VPN_RUNNING: VpnStatusView = {
  ...VPN_OFF,
  server: 'running',
  httpsUrl: 'https://10.20.30.40:8443',
  setupUrl: 'http://10.20.30.40:8444/setup',
  caFingerprint: 'AB:CD',
}

const DEV_TUNNEL = {
  enabled: true,
  tunnelId: 'abc123x.asse',
  publicHost: 'abc123x-4870.asse.devtunnels.ms',
  cliPath: null,
}

function withVpnAndDevTunnel(): ReturnType<typeof settingsView> {
  const base = withVpn()
  return { ...base, config: { ...base.config, devTunnel: DEV_TUNNEL } }
}

it('each way pairs only through itself, with its own QR and steps', async () => {
  const open: PairingView = {
    code: 'ABC234',
    expiresAt: new Date(Date.now() + 300_000).toISOString(),
    pending: null,
  }
  const base = status([], open, VPN_RUNNING)
  stubFetch(() =>
    jsonResponse({
      ...base,
      devTunnel: { ...base.devTunnel, account: 'me@example.com', tunnel: 'running' },
    }),
  )
  renderWithQuery(<RemoteSection settings={withVpnAndDevTunnel()} via="devTunnel" />)

  expect(await screen.findByText(/sign in to Microsoft as me@example\.com/)).toBeInTheDocument()
  // The Dev Tunnels card above holds the tunnel's QR, so this card does not repeat it.
  expect(screen.queryByRole('img')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: /abc123x-4870/ })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'VPN' })).not.toBeInTheDocument()
})

it('the waiting request shows under the way it came in only', async () => {
  const open: PairingView = {
    code: null,
    expiresAt: null,
    pending: { name: 'iPhone', email: null, ip: '203.0.113.9', via: 'devTunnel', at: '' },
  }
  stubFetch(() => jsonResponse(status([], open, VPN_RUNNING)))
  const { unmount } = renderWithQuery(
    <RemoteSection settings={withVpnAndDevTunnel()} via="devTunnel" />,
  )
  expect(await screen.findByText(/iPhone - 203\.0\.113\.9/)).toBeInTheDocument()
  unmount()
  renderWithQuery(<RemoteSection settings={withVpnAndDevTunnel()} via="vpn" />)
  await screen.findByRole('button', { name: 'Pair a device' })
  expect(screen.queryByText(/203\.0\.113\.9/)).not.toBeInTheDocument()
})

it('lists only the devices of its way, an unknown one under VPN, and flags a second push', async () => {
  const devices = [
    remoteDevice({
      id: 'a',
      name: 'iPhone',
      via: 'vpn',
      pushEnabled: true,
      hasPushSubscription: true,
    }),
    remoteDevice({
      id: 'b',
      name: 'iphone',
      via: 'devTunnel',
      pushEnabled: true,
      hasPushSubscription: true,
    }),
    remoteDevice({ id: 'c', name: 'iPad', via: null }),
  ]
  stubFetch(() => jsonResponse(status(devices)))
  renderWithQuery(<RemoteSection settings={configured()} via="vpn" />)

  const [vpnRow, padRow, ...rest] = await screen.findAllByRole('listitem')
  expect(rest).toHaveLength(0)
  expect(vpnRow).toHaveTextContent('iphone (Dev Tunnels) also gets notifications')
  expect(padRow).toHaveTextContent('iPad')
  expect(padRow).toHaveTextContent('Way in not known yet')
})

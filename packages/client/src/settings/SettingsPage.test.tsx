import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import {
  jsonResponse,
  remoteDevice,
  renderRemote,
  renderWithQuery,
  settingsView,
  stubFetch,
} from '../testSupport.js'
import { SettingsPage } from './SettingsPage.js'
import { searchEntries, settingsGroups, settingsLocation } from './settingsGroups.js'

const VPN = {
  enabled: false,
  address: '10.0.0.5',
  httpsPort: 8443,
  setupPort: 8444,
  allowedRanges: ['10.0.0.0/16'],
}

afterEach(() => {
  cleanup()
  window.location.hash = ''
  vi.unstubAllGlobals()
})

function onPhone(): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('max-width'),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }))
}

it('shows one entry at a time and switches with the menu', async () => {
  stubFetch(() => jsonResponse(settingsView()))
  renderWithQuery(<SettingsPage />)
  expect(await screen.findByRole('heading', { level: 2, name: 'Appearance' })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { level: 2, name: 'Notices' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Connections' }))
  expect(await screen.findByRole('heading', { level: 2, name: 'Jira' })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { level: 2, name: 'Appearance' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: /^Jira/ })).toHaveAttribute('aria-current', 'page')
  expect(screen.getByRole('button', { name: 'Connections' })).toHaveAttribute(
    'aria-current',
    'page',
  )
  fireEvent.click(screen.getByRole('button', { name: /^Teams/ }))
  expect(await screen.findByRole('heading', { level: 2, name: 'Teams' })).toBeInTheDocument()
})

it('the tab of an entry shows whether it is set up', async () => {
  const view = settingsView()
  stubFetch(() =>
    jsonResponse(
      settingsView({
        config: { ...view.config, vpn: { ...VPN, enabled: true } },
      }),
    ),
  )
  renderWithQuery(<SettingsPage />)
  await screen.findByRole('heading', { level: 2, name: 'Appearance' })
  fireEvent.click(screen.getByRole('button', { name: 'Phone' }))
  const vpn = await screen.findByRole('button', { name: /^VPN access/ })
  expect(within(vpn).getByRole('img', { name: 'Set up and on' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Connections' }))
  const jira = await screen.findByRole('button', { name: /^Jira/ })
  expect(within(jira).getByRole('img', { name: 'Not set up or off' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Work' }))
  const holidays = await screen.findByRole('button', { name: 'Public holidays' })
  expect(within(holidays).queryByRole('img')).toBeNull()
})

it('a status dot explains itself: a tooltip, and a name for a screen reader on a phone', async () => {
  stubFetch(() => jsonResponse(settingsView()))
  window.location.hash = '#/settings/jira'
  const { unmount } = renderWithQuery(<SettingsPage />)
  await screen.findByRole('heading', { level: 2, name: 'Jira' })
  const dot = within(screen.getByRole('button', { name: /^Jira/ })).getByRole('img')
  fireEvent.pointerMove(document.body, { pointerType: 'mouse' })
  fireEvent.pointerEnter(dot, { pointerType: 'mouse' })
  expect(await screen.findByRole('tooltip')).toHaveTextContent('Not set up or off')
  unmount()

  onPhone()
  renderWithQuery(<SettingsPage />)
  const jira = await screen.findByRole('button', { name: /^Jira/ })
  expect(await within(jira).findByRole('img', { name: 'Not set up or off' })).toBeInTheDocument()
})

it('the search box lists matching sections from every group', async () => {
  stubFetch(() => jsonResponse(settingsView()))
  renderWithQuery(<SettingsPage />)
  await screen.findByRole('heading', { level: 2, name: 'Appearance' })
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search settings' }), {
    target: { value: 'jql' },
  })
  expect(await screen.findByRole('heading', { level: 2, name: 'Jira' })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { level: 2, name: 'Appearance' })).not.toBeInTheDocument()
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search settings' }), {
    target: { value: 'zzzz' },
  })
  expect(screen.getByRole('status')).toHaveTextContent('No settings match')
})

it('searchEntries needs every word and returns nothing for a blank query', () => {
  const groups = settingsGroups()
  expect(searchEntries(groups, '  ')).toEqual([])
  expect(searchEntries(groups, 'jira token').map((entry) => entry.id)).toEqual(['jira'])
  expect(searchEntries(groups, 'jira zzzz')).toEqual([])
})

it('searchEntries takes Vietnamese with or without accents, and whole word beginnings only', () => {
  const ids = (query: string): readonly string[] =>
    searchEntries(settingsGroups(), query).map((entry) => entry.id)
  expect(ids('bảng công')).toContain('timesheet')
  expect(ids('cham cong')).toContain('timesheet')
  expect(ids('mật khẩu')).toEqual(['backup'])
  expect(ids('ngon ngu')).toEqual(['appearance'])
  expect(ids('port')).toEqual(['vpn'])
})

it('a search result names its page and opens it', async () => {
  stubFetch(() => jsonResponse(settingsView()))
  renderWithQuery(<SettingsPage />)
  await screen.findByRole('heading', { level: 2, name: 'Appearance' })
  const box = screen.getByRole('searchbox', { name: 'Search settings' })
  fireEvent.change(box, { target: { value: 'jql' } })
  fireEvent.click(await screen.findByRole('button', { name: 'Connections / Jira' }))
  expect(box).toHaveValue('')
  expect(window.location.hash).toBe('#/settings/jira')
})

it('edits not saved yet survive a look at another entry, are marked, and can be discarded', async () => {
  window.location.hash = '#/settings/ado'
  stubFetch(() => jsonResponse(settingsView()))
  renderWithQuery(<SettingsPage />)
  fireEvent.change(await screen.findByLabelText('Project'), { target: { value: 'Draft' } })
  expect(screen.getByText('Not saved yet')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'General' }))
  await screen.findByRole('heading', { level: 2, name: 'Appearance' })
  // The group carries the mark while another one is open.
  const connections = screen.getByRole('button', { name: 'Connections' })
  expect(connections).toHaveTextContent('Unsaved')
  fireEvent.click(connections)
  fireEvent.click(await screen.findByRole('button', { name: /^Azure DevOps.*Unsaved/ }))
  expect(await screen.findByLabelText('Project')).toHaveValue('Draft')
  fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }))
  expect(screen.getByLabelText('Project')).toHaveValue('')
  expect(screen.queryByText('Not saved yet')).toBeNull()
})

it('the hash names an entry, or a group for its first entry', () => {
  const groups = settingsGroups()
  const at = (hash: string): [string, boolean] => {
    const location = settingsLocation(groups, hash)
    return [location.entry.id, location.picked]
  }
  expect(at('#/settings/jira')).toEqual(['jira', true])
  expect(at('#/settings/work')).toEqual(['workspace', true])
  expect(at('#/settings')).toEqual(['appearance', false])
  expect(at('#/settings/nope')).toEqual(['appearance', false])
})

it('a phone shows the menu first, then one entry with a way back', async () => {
  onPhone()
  window.location.hash = '#/settings'
  stubFetch(() => jsonResponse(settingsView()))
  renderWithQuery(<SettingsPage />)
  fireEvent.click(await screen.findByRole('button', { name: 'Connections' }))
  expect(await screen.findByRole('heading', { level: 2, name: 'Jira' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Work' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'All settings' }))
  expect(await screen.findByRole('button', { name: 'Work' })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { level: 2, name: 'Jira' })).toBeNull()
})

it('the guide has its own entry', async () => {
  stubFetch(() => jsonResponse(settingsView()))
  renderWithQuery(<SettingsPage />)
  await screen.findByRole('heading', { level: 2, name: 'Appearance' })
  expect(screen.queryByRole('heading', { level: 2, name: 'Guide' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Guide' }))
  expect(await screen.findByRole('heading', { level: 2, name: 'Guide' })).toBeInTheDocument()
})

it('remote settings shows the full settings page with this device', async () => {
  window.location.hash = '#/settings/remote'
  stubFetch((url) =>
    jsonResponse(url === '/api/me' ? { mode: 'remote', device: remoteDevice() } : settingsView()),
  )
  renderRemote(<SettingsPage />)
  expect(await screen.findByRole('heading', { level: 2, name: 'Device' })).toBeInTheDocument()
  expect(await screen.findByText('iPhone')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'General' })).toBeInTheDocument()
  const remoteGroup = settingsGroups(true).find((group) => group.id === 'remote')
  expect(remoteGroup?.entries[0]?.id).toBe('thisDevice')
})

it('on a phone the PC-only entries move to a last group of their own', () => {
  const groups = settingsGroups(true)
  const last = groups.at(-1)
  expect(last?.id).toBe('pcOnly')
  expect(last?.entries.map((entry) => entry.id)).toEqual([
    'backup',
    'jira',
    'ado',
    'teams',
    'timesheet',
    'workspace',
    'autopilot',
    'vpn',
    'devTunnel',
  ])
  expect(groups.map((group) => group.id)).toEqual([
    'general',
    'notices',
    'work',
    'remote',
    'guide',
    'pcOnly',
  ])
  expect(
    groups.slice(0, -1).some((group) => group.entries.some((entry) => entry.pcOnly === true)),
  ).toBe(false)
})

it('local settings hides this device', async () => {
  window.location.hash = '#/settings/remote'
  stubFetch(() => jsonResponse(settingsView()))
  renderWithQuery(<SettingsPage />)
  expect(await screen.findByRole('heading', { level: 2, name: 'VPN access' })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { level: 2, name: 'Device' })).not.toBeInTheDocument()
  expect(
    settingsGroups()
      .flatMap((group) => group.entries)
      .some((entry) => entry.id === 'thisDevice'),
  ).toBe(false)
})

it('on a phone, a PC-only entry says so above it; a personal one does not', async () => {
  window.location.hash = '#/settings/jira'
  stubFetch((url) =>
    jsonResponse(url === '/api/me' ? { mode: 'remote', device: remoteDevice() } : settingsView()),
  )
  const { unmount } = renderRemote(<SettingsPage />)
  expect(await screen.findByRole('heading', { level: 2, name: 'Jira' })).toBeInTheDocument()
  expect(screen.getByText(/Only on the PC/)).toBeInTheDocument()
  expect(screen.getByTestId('read-only')).toHaveAttribute('inert')
  unmount()

  window.location.hash = '#/settings/appearance'
  renderRemote(<SettingsPage />)
  expect(await screen.findByRole('heading', { level: 2, name: 'Appearance' })).toBeInTheDocument()
  expect(screen.queryByText(/Only on the PC/)).not.toBeInTheDocument()
  expect(screen.queryByTestId('read-only')).not.toBeInTheDocument()
})

it('on the PC no entry carries the PC-only note', async () => {
  window.location.hash = '#/settings/jira'
  stubFetch(() => jsonResponse(settingsView()))
  renderWithQuery(<SettingsPage />)
  expect(await screen.findByRole('heading', { level: 2, name: 'Jira' })).toBeInTheDocument()
  expect(screen.queryByText(/Only on the PC/)).not.toBeInTheDocument()
})

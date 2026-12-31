import { fireEvent, screen } from '@testing-library/react'
import type { SourceVersion, VersionView } from '@workmate/core'
import { afterEach, expect, it, vi } from 'vitest'
import { UpdatePill } from '../shell/UpdatePill.js'
import {
  jsonResponse,
  renderRemote,
  renderWithQuery,
  settingsView,
  stubFetch,
} from '../testSupport.js'
import { VersionSection } from './VersionSection.js'

const SOURCE: SourceVersion = {
  dir: 'C:\\src\\workmate',
  release: null,
  unbuilt: false,
  packagesBehind: 0,
  commitsBehind: 0,
  fetchedAt: '2026-12-01T08:00:00Z',
}

function show(view: Partial<VersionView>, status = 200): void {
  const body = {
    version: '1.2.3',
    builtAt: '2026-12-01T09:00:00Z',
    outdated: false,
    source: SOURCE,
  }
  stubFetch(() => jsonResponse({ ...body, ...view }, status))
  renderWithQuery(
    <>
      <UpdatePill />
      <VersionSection settings={settingsView()} />
    </>,
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  delete window.__workmateDesktop
  delete window.__workmateDesktopCanUpdate
  delete window.chrome
})

it('says it is the latest and shows no pill', async () => {
  show({})
  expect(await screen.findByText('This is the latest version.')).toBeInTheDocument()
  expect(screen.getByText(/Running v1\.2\.3, built/)).toBeInTheDocument()
  expect(screen.queryByRole('button')).toBeNull()
})

it('names the last release and what came after it over the number in package.json', async () => {
  show({ source: { ...SOURCE, release: { version: '1.4.0', commitsSince: 29 } } })
  expect(await screen.findByText(/Running v1\.4\.0 \+ 29 commits, built/)).toBeInTheDocument()
})

it('claims only the latest build when nothing was compared with GitHub', async () => {
  show({ source: null })
  expect(await screen.findByText('The server runs the latest build.')).toBeInTheDocument()
})

it('lists everything missing and the pill opens the version', async () => {
  show({ source: { ...SOURCE, unbuilt: true, packagesBehind: 3, commitsBehind: 2 } })
  fireEvent.click(await screen.findByRole('button', { name: 'Update ready' }))
  expect(window.location.hash).toBe('#/settings/version')
  const steps = screen.getAllByRole('listitem').map((item) => item.textContent)
  expect(steps).toHaveLength(3)
  expect(steps[0]).toContain('2 new commits')
  expect(steps[1]).toContain('C:\\src\\workmate')
  expect(screen.queryByRole('button', { name: 'Restart server' })).toBeNull()
})

it('restarts an outdated server from the desktop app after a confirm', async () => {
  const postMessage = vi.fn()
  window.__workmateDesktop = true
  window.chrome = {
    webview: { postMessage, addEventListener: vi.fn(), removeEventListener: vi.fn() },
  }
  show({ outdated: true })
  fireEvent.click(await screen.findByRole('button', { name: 'Restart server' }))
  expect(postMessage).not.toHaveBeenCalled()
  const dialog = await screen.findByRole('dialog', { name: 'Restart server' })
  const confirm = [...dialog.querySelectorAll('button')].at(-1)
  fireEvent.click(confirm ?? dialog)
  expect(postMessage).toHaveBeenCalledWith({ type: 'server', action: 'restart' })
})

it('one button in the desktop app brings everything a clone lacks', async () => {
  const postMessage = vi.fn()
  window.__workmateDesktop = true
  window.__workmateDesktopCanUpdate = true
  window.chrome = {
    webview: { postMessage, addEventListener: vi.fn(), removeEventListener: vi.fn() },
  }
  show({ outdated: true, source: { ...SOURCE, packagesBehind: 28 } })
  fireEvent.click(await screen.findByRole('button', { name: 'Update and restart' }))
  expect(postMessage).toHaveBeenCalledWith({ type: 'server', action: 'update' })
  expect(screen.queryByRole('button', { name: 'Restart server' })).toBeNull()
  expect(screen.queryByText(/npm install/)).toBeNull()
})

it('takes a server without the route for an old one', async () => {
  show({}, 404)
  expect(await screen.findByText(/the server still runs the old build/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Update ready' })).toBeInTheDocument()
})

it('shows no pill on a phone', async () => {
  stubFetch(() => jsonResponse({ version: '1.2.3', builtAt: null, outdated: true, source: null }))
  renderRemote(
    <>
      <UpdatePill />
      <VersionSection settings={settingsView()} />
    </>,
  )
  await screen.findByText('Running v1.2.3.')
  expect(screen.queryByRole('button')).toBeNull()
})

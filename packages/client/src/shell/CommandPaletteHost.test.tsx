import { fireEvent, screen, waitFor } from '@testing-library/react'
import type { BoardView, WorkspaceView } from '@workmate/core'
import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest'
import { jsonResponse, renderWithQuery, stubFetch } from '../testSupport.js'
import { CommandPaletteHost } from './CommandPaletteHost.js'

function boardRow(key: string, summary: string): BoardView['rows'][number] {
  return {
    ticket: {
      key,
      summary,
      dueDate: null,
      eta: null,
      devPriority: null,
      status: 'In Progress',
      statusCategory: null,
      statusCategoryChangedAt: null,
      issueType: null,
      timeSpentSeconds: null,
      updated: null,
      parentKey: null,
      linkedKeys: [],
    },
    section: 'inProgress',
    dueUrgency: 'none',
    etaUrgency: 'none',
    url: `https://example.atlassian.net/browse/${key}`,
  }
}

const BOARD: BoardView = {
  connected: true,
  lastPoll: null,
  today: '2026-12-02',
  rows: [boardRow('MDP-1', 'Fix the label'), boardRow('MDP-8627', 'Printify order stuck')],
}

const WORKSPACE: WorkspaceView = {
  configured: true,
  tabs: [{ id: 'MDP-1', kind: 'ticket', folder: null, sessions: ['MDP-1'] }],
  sessions: [],
  starting: [],
  recentFolders: [],
}

// The palette chunk pulls in the Settings page; compiling it once here keeps each test inside its timeout.
beforeAll(async () => {
  await import('./CommandPalette.js')
}, 30_000)

beforeEach(() => {
  window.location.hash = '#/tickets'
  stubFetch((url) => {
    if (url === '/api/board') {
      return jsonResponse(BOARD)
    }
    if (url === '/api/workspace') {
      return jsonResponse(WORKSPACE)
    }
    return jsonResponse({})
  })
})

afterEach(() => {
  window.location.hash = ''
})

async function openPalette(): Promise<HTMLElement> {
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
  return screen.findByRole('searchbox', { name: 'Go to' })
}

it('Ctrl+K opens the palette; a ticket number finds the ticket and Enter goes to its tab', async () => {
  renderWithQuery(<CommandPaletteHost />)
  const search = await openPalette()
  fireEvent.change(search, { target: { value: '8627' } })
  expect(await screen.findByRole('menuitem', { name: /MDP-8627/ })).toBeInTheDocument()
  expect(screen.queryByRole('menuitem', { name: /MDP-1 / })).toBeNull()
  fireEvent.change(search, { target: { value: 'label' } })
  expect(await screen.findByRole('menuitem', { name: /MDP-1/ })).toBeInTheDocument()
  expect(screen.queryByRole('menuitem', { name: /MDP-8627/ })).toBeNull()
  fireEvent.keyDown(search, { key: 'ArrowDown' })
  fireEvent.keyDown(search, { key: 'Enter' })
  fireEvent.keyUp(search, { key: 'Enter' })
  await waitFor(() => {
    expect(window.location.hash).toBe('#/workspace/MDP-1')
  })
  expect(screen.queryByRole('searchbox', { name: 'Go to' })).toBeNull()
})

it('a settings word goes to that settings entry', async () => {
  renderWithQuery(<CommandPaletteHost />)
  const search = await openPalette()
  fireEvent.change(search, { target: { value: 'jql' } })
  fireEvent.click(await screen.findByRole('menuitem', { name: /Jira/ }))
  await waitFor(() => {
    expect(window.location.hash).toBe('#/settings/jira')
  })
})

it('says so when nothing matches', async () => {
  renderWithQuery(<CommandPaletteHost />)
  const search = await openPalette()
  fireEvent.change(search, { target: { value: 'zzzz' } })
  expect(await screen.findByText('Nothing matches')).toBeInTheDocument()
})

it('a Ctrl+K a text editor already handled (a Teams link) does not open it', async () => {
  renderWithQuery(<CommandPaletteHost />)
  const handled = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, cancelable: true })
  handled.preventDefault()
  window.dispatchEvent(handled)
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(screen.queryByRole('searchbox', { name: 'Go to' })).toBeNull()
})

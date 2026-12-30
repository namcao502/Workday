import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import type { AppError, BoardRow, BoardView, SettingsView, WorkView } from '@workmate/core'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { BoardPage } from './BoardPage.js'
import { navigateToBoard } from '../shell/pages.js'
import { clearUndo } from '../ui/undo.js'
import { UndoHost } from '../ui/UndoHost.js'
import { suggestion, workView } from './workTestSupport.js'
import {
  jsonResponse,
  settingsView,
  stubFetch,
  stubMatchMedia,
  renderWithQuery,
  renderRemote,
  type FetchMock,
} from '../testSupport.js'

function row(
  key: string,
  section: BoardRow['section'],
  summary: string,
  overrides: Partial<BoardRow['ticket']> = {},
  dueUrgency: BoardRow['dueUrgency'] = 'none',
): BoardRow {
  return {
    ticket: {
      key,
      summary,
      dueDate: null,
      eta: null,
      devPriority: null,
      status: 'To Do',
      statusCategory: null,
      statusCategoryChangedAt: null,
      issueType: null,
      timeSpentSeconds: null,
      updated: null,
      parentKey: null,
      linkedKeys: [],
      ...overrides,
    },
    section,
    dueUrgency,
    etaUrgency: 'none',
    url: `https://example.atlassian.net/browse/${key}`,
  }
}

function boardView(rows: readonly BoardRow[], overrides: Partial<BoardView> = {}): BoardView {
  return { connected: true, lastPoll: null, today: '2026-11-12', rows, ...overrides }
}

function connectedSettings(): SettingsView {
  const base = settingsView()
  return {
    ...base,
    config: {
      ...base.config,
      jira: {
        baseUrl: 'https://example.atlassian.net',
        email: 'me@example.com',
        projectKey: 'MDP',
        assignedJql: 'assignee = currentUser()',
        mineJql: 'assignee = currentUser()',
        maxResults: 50,
        etaFieldId: null,
        devPriorityFieldId: null,
        statusFlow: {
          preWorkStatuses: [],
          reworkStatuses: [],
          readyToTestPath: [],
          developerStatuses: [],
        },
        suggestions: null,
      },
    },
  }
}

interface Backend {
  readonly board: BoardView
  readonly addResponse?: Response
  readonly work?: WorkView
}

function stubBackend({ board, addResponse, work }: Backend): FetchMock {
  return stubFetch((url) => {
    if (url === '/api/settings') {
      return jsonResponse(connectedSettings())
    }
    if (url === '/api/work') {
      return jsonResponse(work ?? workView())
    }
    if (url === '/api/board/add') {
      return addResponse ?? jsonResponse({ ok: true })
    }
    return jsonResponse(board)
  })
}

function postedUrls(fetchMock: FetchMock): readonly string[] {
  return fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST').map(([url]) => url)
}

beforeEach(() => {
  stubMatchMedia(false)
})

afterEach(() => {
  clearUndo()
  vi.unstubAllGlobals()
  window.location.hash = ''
  localStorage.clear()
})

// Dismissed and Check now wait in the page's menu.
async function pickFromMenu(name: RegExp): Promise<void> {
  fireEvent.click(await screen.findByRole('button', { name: 'More actions' }))
  fireEvent.click(await screen.findByRole('menuitem', { name }))
}

const TWO_VIEWS = boardView([
  row('MDP-1', 'new', 'Alpha work'),
  row('MDP-2', 'done', 'Beta finished'),
])

it('the search switches to the view that has hits unless the user picked one', async () => {
  stubBackend({ board: TWO_VIEWS })
  renderWithQuery(<BoardPage />)
  await screen.findByText('Alpha work')
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'beta' } })
  await waitFor(() => {
    expect(screen.getByRole('radio', { name: 'Done (1)' })).toHaveAttribute('aria-checked', 'true')
  })
  expect(screen.getByRole('radio', { name: 'Working (0)' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('radio', { name: 'Working (0)' }))
  await new Promise((resolve) => setTimeout(resolve, 300))
  expect(screen.getByRole('radio', { name: 'Working (0)' })).toHaveAttribute('aria-checked', 'true')
})

it('typing a key not on the board shows Add KEY and Enter adds it', async () => {
  const fetchMock = stubBackend({ board: TWO_VIEWS })
  renderWithQuery(<BoardPage />)
  const searchBox = screen.getByRole('searchbox')
  fireEvent.change(searchBox, { target: { value: 'mdp-9' } })
  await screen.findByRole('button', { name: 'Add MDP-9' })
  fireEvent.keyDown(searchBox, { key: 'Enter' })
  await waitFor(() => {
    expect(postedUrls(fetchMock)).toContain('/api/board/add')
  })
  await waitFor(() => {
    expect(searchBox).toHaveValue('')
  })
})

it('an add error shows under the search box', async () => {
  const error: AppError = { code: 'notFound', key: 'MDP-9' }
  stubBackend({ board: TWO_VIEWS, addResponse: jsonResponse({ ok: false, error }, 409) })
  renderWithQuery(<BoardPage />)
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'MDP-9' } })
  fireEvent.click(await screen.findByRole('button', { name: 'Add MDP-9' }))
  expect(await screen.findByText('MDP-9 was not found')).toBeInTheDocument()
})

it('Dismiss in the row menu calls the dismiss action', async () => {
  const fetchMock = stubBackend({ board: TWO_VIEWS })
  renderWithQuery(<BoardPage />)
  fireEvent.click(await screen.findByRole('button', { name: 'Actions for MDP-1' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Dismiss' }))
  await waitFor(() => {
    expect(postedUrls(fetchMock)).toContain('/api/board/MDP-1/dismiss')
  })
})

it('Dismiss offers an undo that restores the ticket', async () => {
  const fetchMock = stubBackend({ board: TWO_VIEWS })
  renderWithQuery(
    <>
      <BoardPage />
      <UndoHost />
    </>,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Actions for MDP-1' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Dismiss' }))
  expect(await screen.findByText('MDP-1 dismissed')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  await waitFor(() => {
    expect(postedUrls(fetchMock)).toContain('/api/board/MDP-1/restore')
  })
  await waitFor(() => {
    expect(screen.queryByText('MDP-1 dismissed')).toBeNull()
  })
})

it('Done offers an undo that reopens the ticket', async () => {
  const fetchMock = stubBackend({ board: TWO_VIEWS })
  renderWithQuery(
    <>
      <BoardPage />
      <UndoHost />
    </>,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Actions for MDP-1' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Done' }))
  expect(await screen.findByText('MDP-1 marked done')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  await waitFor(() => {
    expect(postedUrls(fetchMock)).toContain('/api/board/MDP-1/reopen')
  })
})

it('a failed row action says why', async () => {
  stubFetch((url) => {
    if (url === '/api/settings') {
      return jsonResponse(connectedSettings())
    }
    if (url === '/api/work') {
      return jsonResponse(workView())
    }
    if (url === '/api/board/MDP-1/dismiss') {
      return jsonResponse({ error: { code: 'jiraUnreachable' } }, 502)
    }
    return jsonResponse(TWO_VIEWS)
  })
  renderWithQuery(<BoardPage />)
  fireEvent.click(await screen.findByRole('button', { name: 'Actions for MDP-1' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Dismiss' }))
  expect(await screen.findByText('Jira could not be reached')).toBeInTheDocument()
})

it('a failed board read shows the error and retries', async () => {
  let boardOk = false
  stubFetch((url) => {
    if (url === '/api/settings') {
      return jsonResponse(connectedSettings())
    }
    if (url === '/api/work') {
      return jsonResponse(workView())
    }
    return boardOk ? jsonResponse(TWO_VIEWS) : new Response('boom', { status: 500 })
  })
  renderWithQuery(<BoardPage />)
  expect(
    await screen.findByText(
      /^Could not load this page: The Workmate server hit an error \(500\)\..*server\.log/,
    ),
  ).toBeInTheDocument()
  boardOk = true
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByText('Alpha work')).toBeInTheDocument()
})

it("an overdue ticket's due cell uses the overdue color, a done ticket's never does", async () => {
  const board = boardView([
    row('MDP-1', 'new', 'Late work', { dueDate: '2026-11-10' }, 'overdue'),
    row('MDP-2', 'done', 'Finished late', { dueDate: '2026-11-11' }, 'overdue'),
  ])
  stubBackend({ board })
  renderWithQuery(<BoardPage />)
  expect(await screen.findByText('Nov 10')).toHaveAttribute('data-overdue')
  fireEvent.click(screen.getByRole('radio', { name: 'Done (1)' }))
  expect(screen.getByText('Nov 11')).not.toHaveAttribute('data-overdue')
})

it('without Jira the page links to Settings instead of a table', async () => {
  stubBackend({ board: boardView([], { connected: false }) })
  renderWithQuery(<BoardPage />)
  expect(await screen.findByText('Jira is not connected yet.')).toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Open Settings' }))
  expect(window.location.hash).toBe('#/settings/jira')
})

it('without Jira the saved tickets are not counted in a view switch the page does not show', async () => {
  stubBackend({ board: { ...TWO_VIEWS, connected: false } })
  renderWithQuery(<BoardPage />)
  expect(await screen.findByText('Jira is not connected yet.')).toBeInTheDocument()
  expect(screen.queryByRole('radiogroup', { name: 'Board view' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'More actions' })).not.toBeInTheDocument()
})

it('a board act device keeps Check now and the row menu', async () => {
  stubBackend({ board: TWO_VIEWS })
  renderRemote(<BoardPage />)
  expect(await screen.findByRole('button', { name: 'Actions for MDP-1' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
  expect(await screen.findByRole('menuitem', { name: /Check now/ })).toBeInTheDocument()
})

interface WorkspaceBackend {
  readonly configured: boolean
  readonly openKeys?: readonly string[]
  readonly open?: Response
}

function stubWorkspaceBackend({ configured, openKeys = [], open }: WorkspaceBackend): FetchMock {
  const workspace = {
    configured,
    tabs: openKeys.map((id) => ({ id, kind: 'ticket', folder: null, sessions: [id] })),
    sessions: [],
    starting: [],
    recentFolders: [],
  }
  return stubFetch((url) => {
    if (url === '/api/settings') {
      return jsonResponse(connectedSettings())
    }
    if (url === '/api/workspace') {
      return jsonResponse(workspace)
    }
    if (url.startsWith('/api/workspace/open/')) {
      return open ?? jsonResponse({ ok: true, warning: null })
    }
    if (url.startsWith('/api/workspace/start/')) {
      return jsonResponse({ ok: true, warning: null })
    }
    return jsonResponse(TWO_VIEWS)
  })
}

async function openRowMenu(): Promise<void> {
  fireEvent.click(await screen.findByRole('button', { name: 'Actions for MDP-1' }))
}

it('Start and Open show in the Working menu once the workspace is configured', async () => {
  stubWorkspaceBackend({ configured: true })
  renderWithQuery(<BoardPage />)
  await screen.findByText('Alpha work')
  await openRowMenu()
  await screen.findByRole('menuitem', { name: 'Start' })
  expect(screen.getByRole('menuitem', { name: 'Open' })).toBeInTheDocument()
})

it('Start and Open are hidden while the workspace is not configured', async () => {
  const fetchMock = stubWorkspaceBackend({ configured: false })
  renderWithQuery(<BoardPage />)
  await screen.findByText('Alpha work')
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/workspace',
      expect.objectContaining({ method: 'GET' }),
    )
  })
  await new Promise((resolve) => setTimeout(resolve, 50))
  await openRowMenu()
  expect(screen.queryByRole('menuitem', { name: 'Start' })).not.toBeInTheDocument()
  expect(screen.queryByRole('menuitem', { name: 'Open' })).not.toBeInTheDocument()
})

it('Start is hidden for a ticket that already has an open tab', async () => {
  stubWorkspaceBackend({ configured: true, openKeys: ['MDP-1'] })
  renderWithQuery(<BoardPage />)
  await screen.findByText('Alpha work')
  await openRowMenu()
  await screen.findByRole('menuitem', { name: 'Open' })
  expect(screen.queryByRole('menuitem', { name: 'Start' })).not.toBeInTheDocument()
})

it('a click on the summary opens the ticket, and a ticket with a tab is marked', async () => {
  const fetchMock = stubWorkspaceBackend({ configured: true, openKeys: ['MDP-1'] })
  renderWithQuery(<BoardPage />)
  expect(await screen.findByRole('img', { name: 'Open in the Workspace' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /^Alpha work/ }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith('/api/workspace/open/MDP-1', expect.anything())
  })
})

it('Open asks before recreating a missing worktree, then sends recreate', async () => {
  const fetchMock = stubWorkspaceBackend({
    configured: true,
    open: jsonResponse({ ok: false, confirmRecreate: true }, 409),
  })
  renderWithQuery(<BoardPage />)
  await screen.findByText('Alpha work')
  await openRowMenu()
  await screen.findByRole('menuitem', { name: 'Open' })
  fireEvent.click(screen.getByRole('menuitem', { name: 'Open' }))
  expect(
    await screen.findByText('MDP-1 has no worktree. Create one and open it?'),
  ).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Create' }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/workspace/open/MDP-1',
      expect.objectContaining({ body: JSON.stringify({ recreate: true }) }),
    )
  })
})

const WITH_SUGGESTIONS = workView({
  suggestions: {
    epicKey: 'MDP-100',
    items: [
      { ...suggestion('MDP-50'), urgent: true },
      suggestion('MDP-51', { summary: 'Gamma task' }),
    ],
  },
})

it('Available to take is its own view between Working and Done; Dismissed waits in the menu', async () => {
  stubBackend({ board: TWO_VIEWS, work: WITH_SUGGESTIONS })
  renderWithQuery(<BoardPage />)
  await screen.findByText('Alpha work')
  const names = screen.getAllByRole('radio').map((radio) => radio.textContent)
  expect(names).toEqual(['Working (1)', 'Available (2)', 'Done (1)'])
  await pickFromMenu(/^Dismissed/)
  expect(screen.getByRole('radio', { name: 'Dismissed (0)' })).toHaveAttribute(
    'aria-checked',
    'true',
  )
  fireEvent.click(screen.getByRole('radio', { name: /^Working/ }))
  expect(screen.queryByText('Gamma task')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('radio', { name: /^Available/ }))
  expect(await screen.findByText('Gamma task')).toBeInTheDocument()
  expect(screen.queryByText('Alpha work')).not.toBeInTheDocument()
})

it('an Available notice opens the Available view', async () => {
  window.location.hash = '#/tickets?view=available'
  stubBackend({ board: TWO_VIEWS, work: WITH_SUGGESTIONS })
  renderWithQuery(<BoardPage />)
  expect(await screen.findByText('Gamma task')).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: /^Available/ })).toHaveAttribute('aria-checked', 'true')
  // The query is gone, so the same notice clicked again works again.
  expect(window.location.hash).toBe('#/tickets')
})

it('a notice about a ticket opens the view holding its row, even when the page is already open', async () => {
  stubBackend({ board: TWO_VIEWS })
  renderWithQuery(<BoardPage />)
  await screen.findByText('Alpha work')
  act(() => {
    navigateToBoard({ view: null, key: 'MDP-2' })
  })
  expect(await screen.findByText('Beta finished')).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: 'Done (1)' })).toHaveAttribute('aria-checked', 'true')
})

it('an unseen urgent suggestion puts a dot on Available until the view is opened', async () => {
  stubBackend({ board: TWO_VIEWS, work: WITH_SUGGESTIONS })
  const first = renderWithQuery(<BoardPage />)
  const available = await screen.findByRole('radio', { name: /^Available/ })
  await waitFor(() => {
    expect(available.querySelector('[data-testid="view-dot"]')).not.toBeNull()
  })
  fireEvent.click(available)
  await waitFor(() => {
    expect(available.querySelector('[data-testid="view-dot"]')).toBeNull()
  })
  first.unmount()
  renderWithQuery(<BoardPage />)
  const again = await screen.findByRole('radio', { name: /^Available/ })
  await screen.findByText('Alpha work')
  expect(again.querySelector('[data-testid="view-dot"]')).toBeNull()
})

it('without suggestions configured there is no Available view', async () => {
  stubBackend({ board: TWO_VIEWS })
  renderWithQuery(<BoardPage />)
  await screen.findByText('Alpha work')
  expect(screen.queryByRole('radio', { name: /^Available/ })).not.toBeInTheDocument()
})

it('below 1024px the tickets show as cards, not a table squeezing the summary', async () => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query === '(max-width: 1023px)',
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  )
  stubBackend({ board: TWO_VIEWS })
  renderWithQuery(<BoardPage />)
  await screen.findByText('Alpha work')
  expect(screen.queryByRole('table')).toBeNull()
  expect(screen.getAllByRole('listitem').length).toBeGreaterThan(0)
})

it('the menu checks now and says when the last check was', async () => {
  const lastPoll = { at: '2026-11-12T03:00:00Z', ok: true, error: null }
  const fetchMock = stubBackend({ board: { ...TWO_VIEWS, lastPoll } })
  renderWithQuery(<BoardPage />)
  await screen.findByText('Alpha work')
  await pickFromMenu(/^Check now \(/)
  await waitFor(() => {
    expect(postedUrls(fetchMock)).toContain('/api/board/check')
  })
})

it('a phone shows a failed refresh on its own line, leaving the search its width', async () => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('max-width'),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }))
  stubBackend({
    board: {
      ...TWO_VIEWS,
      lastPoll: { at: '2026-11-12T03:00:00Z', ok: false, error: { code: 'pollFailed' } },
    },
  })
  renderWithQuery(<BoardPage />)
  const failed = await screen.findByText('The last refresh failed')
  const menu = screen.getByRole('button', { name: 'More actions' })
  expect(menu.parentElement?.contains(failed)).toBe(false)
})

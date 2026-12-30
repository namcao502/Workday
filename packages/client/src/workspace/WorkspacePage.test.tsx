import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { SessionView, WorkspaceTab, WorkspaceView } from '@workmate/core'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  jsonResponse,
  renderRemote,
  renderWithQuery,
  stubFetch,
  stubMatchMedia,
  type FetchMock,
} from '../testSupport.js'
import { openWorkspaceFile } from './fileLinks.js'
import { boardOf, boardRow } from '../board/workTestSupport.js'
import { WorkspacePage } from './WorkspacePage.js'
import { clearUndo } from '../ui/undo.js'
import { UndoHost } from '../ui/UndoHost.js'

function ticketTab(id: string, extra: readonly string[] = []): WorkspaceTab {
  return { id, kind: 'ticket', folder: null, sessions: [id, ...extra] }
}

function session(name: string, overrides: Partial<SessionView> = {}): SessionView {
  return {
    name,
    running: true,
    wait: null,
    working: false,
    title: null,
    named: false,
    ...overrides,
  }
}

function view(overrides: Partial<WorkspaceView> = {}): WorkspaceView {
  return {
    configured: true,
    tabs: [ticketTab('MDP-1'), ticketTab('MDP-2', ['MDP-2~2'])],
    sessions: [session('MDP-1', { wait: 'finished' }), session('MDP-2'), session('MDP-2~2')],
    starting: [],
    recentFolders: ['C:\\Work\\Notes'],
    ...overrides,
  }
}

const PICKER = /^Workspace tabs: /

async function findOpenTab(name: string): Promise<HTMLElement> {
  return screen.findByRole('button', { name: `Workspace tabs: ${name}` })
}

// The tab menu's last row holds the tickets and folders without a tab.
async function openMore(): Promise<void> {
  fireEvent.click(await findPicker())
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Open a ticket or folder' }))
  await screen.findByRole('menuitem', { name: 'Choose another folder...' })
}

async function findPicker(): Promise<HTMLElement> {
  return screen.findByRole('button', { name: PICKER })
}

// Every tab is in one menu, opened from the button at the start of the top bar.
async function pickTab(name: string): Promise<void> {
  fireEvent.click(await findPicker())
  fireEvent.click(await screen.findByRole('menuitem', { name: new RegExp(`^${name}`) }))
  await screen.findByRole('button', { name: `Workspace tabs: ${name}` })
}

function stubWorkspace(workspace: WorkspaceView): FetchMock {
  return stubFetch((url) => (url === '/api/workspace' ? jsonResponse(workspace) : jsonResponse({})))
}

beforeEach(() => {
  window.location.hash = '#/workspace'
  stubMatchMedia(false)
  vi.stubGlobal('Notification', undefined)
})

afterEach(() => {
  // A test that picks a tab must not hand it to the next as the remembered one.
  localStorage.clear()
  clearUndo()
  vi.unstubAllGlobals()
})

// The left pane starts closed; its tabs in the top bar open it.
async function openLeftPane(): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole('tab', { name: 'Files' }))
  return screen.findByTestId('workspace-left')
}

it('asks to set the dev repo when the workspace is not configured', async () => {
  stubWorkspace(view({ configured: false, tabs: [], sessions: [] }))
  renderWithQuery(<WorkspacePage />)
  expect(await screen.findByText('Set the dev repo in Settings')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Open Settings' })).toBeInTheDocument()
})

it('the menu marks each tab, and its button what the tabs not open are up to', async () => {
  stubWorkspace(view())
  window.location.hash = '#/workspace/MDP-2'
  renderWithQuery(<WorkspacePage />)
  const picker = await findPicker()
  expect(picker.querySelector('[data-mark="finished"]')).not.toBeNull()
  fireEvent.click(picker)
  const first = await screen.findByRole('menuitem', { name: /^MDP-1/ })
  expect(first.querySelector('[data-mark="finished"]')).not.toBeNull()
  expect(screen.getByRole('menuitem', { name: /^MDP-2/ }).querySelector('[data-mark]')).toBeNull()
})

it('the menu says what each ticket is about', async () => {
  stubFetch((url) =>
    jsonResponse(
      url === '/api/workspace'
        ? view()
        : url === '/api/board'
          ? boardOf([boardRow('MDP-2', 'Order API log')])
          : {},
    ),
  )
  renderWithQuery(<WorkspacePage />)
  fireEvent.click(await findPicker())
  expect(await screen.findByRole('menuitem', { name: /MDP-2 ?Order API log/ })).toBeInTheDocument()
})

it('a dot marks which session of the tab is waiting', async () => {
  const tab: WorkspaceTab = {
    id: 'MDP-1',
    kind: 'ticket',
    folder: null,
    sessions: ['MDP-1', 'MDP-1~2'],
  }
  stubWorkspace(
    view({
      tabs: [tab],
      sessions: [
        { name: 'MDP-1', running: true, working: false, wait: null, title: null, named: false },
        {
          name: 'MDP-1~2',
          running: true,
          working: false,
          wait: 'finished',
          title: null,
          named: false,
        },
      ],
    }),
  )
  window.location.hash = '#/workspace/MDP-1'
  renderWithQuery(<WorkspacePage />)
  const sessions = await screen.findByRole('group', { name: 'Claude sessions' })
  const first = within(sessions).getByRole('button', { name: 'Claude' })
  const second = within(sessions).getByRole('button', { name: 'Claude 2' })
  expect(first.querySelector('[data-mark]')).toBeNull()
  expect(second.querySelector('[data-mark="finished"]')).not.toBeNull()
})

it('a middle click on any tab in the menu asks, then closes it', async () => {
  const fetchMock = stubWorkspace(view())
  renderWithQuery(<WorkspacePage />)
  fireEvent.click(await findPicker())
  const tab = await screen.findByRole('menuitem', { name: /^MDP-2/ })
  expect(fireEvent.mouseDown(tab, { button: 1 })).toBe(false) // no autoscroll cursor
  fireEvent(tab, new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }))
  expect(await screen.findByRole('dialog')).toBeInTheDocument()
  expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false)
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close MDP-2' }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/workspace/tabs/MDP-2',
      expect.objectContaining({ method: 'DELETE' }),
    )
  })
})

// A server whose tabs change with what is posted; the chats never load, as a very long one seems not to.
function stubGrowing(): FetchMock {
  let current = view()
  return stubFetch((url, init) => {
    if (init?.method === 'POST' && url === '/api/workspace/terminals') {
      const tab: WorkspaceTab = { id: 'claude7', kind: 'terminal', folder: null, sessions: ['c7'] }
      current = { ...current, tabs: [...current.tabs, tab] }
    } else if (init?.method === 'POST' && url === '/api/workspace/open/MDP-7') {
      current = { ...current, tabs: [...current.tabs, ticketTab('MDP-7')] }
      return jsonResponse({ ok: true, warning: null })
    } else if (init?.method === 'POST' && url.endsWith('/tabs/MDP-1/sessions')) {
      current = {
        ...current,
        tabs: [ticketTab('MDP-1', ['MDP-1~2']), ...current.tabs.slice(1)],
      }
    } else if (url.endsWith('/chat')) {
      return new Promise<Response>(() => undefined) as unknown as Response
    } else if (url === '/api/board') {
      return jsonResponse(boardOf([boardRow('MDP-7', 'Closed yesterday')]))
    }
    return jsonResponse(current)
  })
}

it('a folder, a ticket or a session just opened is shown at once, not after the chats loaded', async () => {
  stubGrowing()
  renderWithQuery(<WorkspacePage />)
  await openMore()
  fireEvent.click(screen.getByRole('menuitem', { name: 'Dev repo' }))
  await waitFor(() => {
    expect(window.location.hash).toBe('#/workspace/claude7')
  })
  await openMore()
  fireEvent.click(await screen.findByRole('menuitem', { name: /MDP-7/ }))
  expect(await findOpenTab('MDP-7')).toBeInTheDocument()
  await pickTab('MDP-1')
  fireEvent.click(screen.getByRole('button', { name: 'Tab actions' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'New Claude session' }))
  await waitFor(() => {
    expect(window.location.hash).toBe(`#/workspace/MDP-1/${encodeURIComponent('MDP-1~2')}`)
  })
})

it('the open-more menu adds a terminal for the dev repo', async () => {
  const fetchMock = stubWorkspace(view())
  renderWithQuery(<WorkspacePage />)
  await openMore()
  fireEvent.click(screen.getByRole('menuitem', { name: 'Dev repo' }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/workspace/terminals',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ folder: null }) }),
    )
  })
})

it('the open-more menu opens a ticket being worked on that has no tab; one without a worktree asks first', async () => {
  const outcomes: Record<string, unknown> = {
    'MDP-7': { ok: true, warning: null },
    'MDP-8': { ok: false, confirmRecreate: true },
  }
  const fetchMock = stubFetch((url, init) => {
    if (url === '/api/workspace') {
      return jsonResponse(view())
    }
    if (url === '/api/board') {
      return jsonResponse(
        boardOf([
          boardRow('MDP-1', 'Has a tab'),
          boardRow('MDP-7', 'Closed yesterday'),
          boardRow('MDP-8', 'Never started'),
          boardRow('MDP-9', 'Finished', 'done'),
        ]),
      )
    }
    const key = /MDP-\d+$/.exec(url)?.[0] ?? ''
    return jsonResponse(init?.method === 'POST' ? (outcomes[key] ?? {}) : {})
  })
  renderWithQuery(<WorkspacePage />)
  await openMore()
  fireEvent.click(await screen.findByRole('menuitem', { name: /MDP-7\s*Closed yesterday/ }))
  await waitFor(() => {
    expect(window.location.hash).toBe('#/workspace/MDP-7')
  })
  await openMore()
  const more = within(screen.getByRole('menu', { name: 'Open a ticket or folder' }))
  expect(more.queryByRole('menuitem', { name: /Has a tab/ })).toBeNull()
  expect(screen.queryByRole('menuitem', { name: /MDP-9/ })).toBeNull()
  fireEvent.click(screen.getByRole('menuitem', { name: /MDP-8/ }))
  expect(await screen.findByText(/MDP-8 has no worktree/)).toBeInTheDocument()
  expect(fetchMock.mock.calls.some(([url]) => url.endsWith('MDP-8'))).toBe(true)
})

it('the open-more menu forgets a recent folder without opening it; the dev repo has no remove', async () => {
  const fetchMock = stubWorkspace(view())
  renderWithQuery(<WorkspacePage />)
  await openMore()
  expect(screen.queryByRole('button', { name: 'Remove Dev repo from the list' })).toBeNull()
  // The whole press a real pointer makes, so the menu item would see it if the X let it through.
  const remove = screen.getByRole('button', { name: 'Remove Notes from the list' })
  fireEvent.pointerDown(remove, { button: 0, pointerId: 1, pointerType: 'mouse' })
  fireEvent.mouseDown(remove, { button: 0 })
  fireEvent.pointerUp(remove, { button: 0, pointerId: 1, pointerType: 'mouse' })
  fireEvent.mouseUp(remove, { button: 0 })
  fireEvent.click(remove, { button: 0 })
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/workspace/recent-folders',
      expect.objectContaining({
        method: 'DELETE',
        body: JSON.stringify({ folder: 'C:\\Work\\Notes' }),
      }),
    )
  })
  expect(fetchMock.mock.calls.some(([url]) => url === '/api/workspace/terminals')).toBe(false)
})

it('Delete on a focused recent folder forgets it; on the dev repo it does nothing', async () => {
  const fetchMock = stubWorkspace(view())
  renderWithQuery(<WorkspacePage />)
  await openMore()
  fireEvent.keyDown(await screen.findByRole('menuitem', { name: 'Dev repo' }), { key: 'Delete' })
  fireEvent.keyDown(screen.getByRole('menuitem', { name: /^Notes/ }), { key: 'Delete' })
  // Focus moves on before the item goes, or the menu loses it and closes.
  expect(document.activeElement).toBe(
    screen.getByRole('menuitem', { name: 'Choose another folder...' }),
  )
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/workspace/recent-folders',
      expect.objectContaining({
        method: 'DELETE',
        body: JSON.stringify({ folder: 'C:\\Work\\Notes' }),
      }),
    )
  })
  const deletes = fetchMock.mock.calls.filter(
    ([url, init]) => url === '/api/workspace/recent-folders' && init?.method === 'DELETE',
  )
  expect(deletes).toHaveLength(1)
  expect(fetchMock.mock.calls.some(([url]) => url === '/api/workspace/terminals')).toBe(false)
})

it('a forgotten folder can be put back from the undo toast, at its old place', async () => {
  const fetchMock = stubWorkspace(view({ recentFolders: ['C:\\Work\\A', 'C:\\Work\\Notes'] }))
  renderWithQuery(
    <>
      <WorkspacePage />
      <UndoHost />
    </>,
  )
  await openMore()
  fireEvent.click(await screen.findByRole('button', { name: 'Remove Notes from the list' }))
  expect(await screen.findByText('Notes removed from the list')).toBeInTheDocument()
  // The menu stays open for more removals; outside it is hidden until it and its parent close.
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
  fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/workspace/recent-folders',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ folder: 'C:\\Work\\Notes', index: 1 }),
      }),
    )
  })
})

it('the workspace page renders no terminal and no .legacy-page', async () => {
  stubWorkspace(view())
  const { container } = renderWithQuery(<WorkspacePage />)
  await openLeftPane()
  expect(container.querySelector('.legacy-page')).toBeNull()
  expect(container.querySelector('.xterm, .terminal-host')).toBeNull()
  expect(screen.getAllByTestId(/^claude-session-/).length).toBeGreaterThan(0)
})

it('keeps every session of the open tab mounted and hides the unselected one', async () => {
  stubWorkspace(view())
  window.location.hash = '#/workspace/MDP-2/MDP-2~2'
  renderWithQuery(<WorkspacePage />)
  await screen.findByTestId('claude-session-MDP-2~2')
  await waitFor(() => {
    expect(screen.getByTestId('claude-session-MDP-2')).toHaveAttribute('hidden')
  })
  expect(screen.getByTestId('claude-session-MDP-2~2')).not.toHaveAttribute('hidden')
  expect(screen.getByTestId('claude-session-MDP-1')).toHaveAttribute('hidden')
})

it('switching tabs back and forth leaves exactly one file pane', async () => {
  stubWorkspace(view({ tabs: [ticketTab('MDP-1'), ticketTab('MDP-2'), ticketTab('MDP-3')] }))
  renderWithQuery(<WorkspacePage />)
  await findOpenTab('MDP-1')
  for (const id of ['MDP-2', 'MDP-3', 'MDP-1', 'MDP-3', 'MDP-2']) {
    await pickTab(id)
    if (screen.queryByTestId('workspace-left') === null) {
      await openLeftPane()
    }
  }
  expect(screen.getAllByTestId('workspace-left')).toHaveLength(1)
})

it('each ticket keeps its own pane tab when switching between tickets', async () => {
  stubWorkspace(view())
  renderWithQuery(<WorkspacePage />)
  await findOpenTab('MDP-1')
  await pickTab('MDP-1')
  fireEvent.click(await screen.findByRole('tab', { name: 'Changes' }))
  await pickTab('MDP-2')
  fireEvent.click(await screen.findByRole('tab', { name: 'Teams' }))
  await pickTab('MDP-1')
  await waitFor(() => {
    expect(screen.getByRole('tab', { name: 'Changes' })).toHaveAttribute('aria-selected', 'true')
  })
  await pickTab('MDP-2')
  await waitFor(() => {
    expect(screen.getByRole('tab', { name: /^Teams/ })).toHaveAttribute('aria-selected', 'true')
  })
  localStorage.clear()
})

it('opens on the chat alone; a pane tab shows it beside the chat, and either can be hidden', async () => {
  stubWorkspace(view())
  renderWithQuery(<WorkspacePage />)
  expect(await screen.findByRole('tab', { name: 'Changes' })).toBeInTheDocument()
  expect(screen.queryByTestId('workspace-left')).toBeNull()
  const left = await openLeftPane()
  fireEvent.click(within(left).getByRole('button', { name: 'Hide panel' }))
  expect(screen.queryByTestId('workspace-left')).toBeNull()

  await openLeftPane()
  fireEvent.click(screen.getByRole('button', { name: 'Tab actions' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Hide chat' }))
  fireEvent.click(
    within(screen.getByTestId('workspace-left')).getByRole('button', { name: 'Show chat' }),
  )
  expect(screen.getByRole('button', { name: 'Hide panel' })).toBeInTheDocument()
})

it('one session needs no row to pick it; the tab menu adds another', async () => {
  const fetchMock = stubWorkspace(view())
  window.location.hash = '#/workspace/MDP-1'
  renderWithQuery(<WorkspacePage />)
  const chat = await screen.findByTestId('claude-session-MDP-1')
  expect(
    within(chat.parentElement ?? document.body).queryByRole('group', { name: 'Claude sessions' }),
  ).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Tab actions' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'New Claude session' }))
  await waitFor(() => {
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(true)
  })
})

it('switching tickets keeps each Claude session mounted instead of remounting it', async () => {
  stubWorkspace(view())
  renderWithQuery(<WorkspacePage />)
  const first = await screen.findByTestId('claude-session-MDP-1')
  for (const id of ['MDP-2', 'MDP-1', 'MDP-2']) {
    await pickTab(id)
  }
  expect(screen.getByTestId('claude-session-MDP-1')).toBe(first)
  expect(screen.getByTestId('claude-session-MDP-1')).toHaveAttribute('hidden')
  expect(screen.getByTestId('claude-session-MDP-2')).not.toHaveAttribute('hidden')
})

it('opens on the tab the user left when the hash names none', async () => {
  localStorage.setItem(
    'workmate.workspace.selection',
    JSON.stringify({ tab: 'MDP-2', session: 'MDP-2' }),
  )
  stubWorkspace(view())
  renderWithQuery(<WorkspacePage />)
  expect(await findOpenTab('MDP-2')).toBeInTheDocument()
  localStorage.clear()
})

it('a notice for a ticket whose tab was closed reopens the tab on its worktree', async () => {
  window.location.hash = '#/workspace/MDP-9?teams=c1'
  let opened = false
  const fetchMock = stubFetch((url, init) => {
    if (url === '/api/workspace/open/MDP-9' && init?.method === 'POST') {
      opened = true
      return jsonResponse({ ok: true })
    }
    if (url === '/api/workspace') {
      return jsonResponse(opened ? view({ tabs: [...view().tabs, ticketTab('MDP-9')] }) : view())
    }
    return jsonResponse({})
  })
  renderWithQuery(<WorkspacePage />)
  expect(await findOpenTab('MDP-9')).toBeInTheDocument()
  const opens = fetchMock.mock.calls.filter(([url]) => url === '/api/workspace/open/MDP-9')
  expect(opens).toHaveLength(1)
  expect(opens[0]?.[1]?.body).toBe('{}')
})

it('a ticket whose worktree is gone is not recreated from a notice: the page says so', async () => {
  window.location.hash = '#/workspace/MDP-9?teams=c1'
  const fetchMock = stubFetch((url) => {
    if (url === '/api/workspace/open/MDP-9') {
      return jsonResponse({ ok: false, confirmRecreate: true })
    }
    return url === '/api/workspace' ? jsonResponse(view()) : jsonResponse({})
  })
  renderWithQuery(<WorkspacePage />)
  expect(
    await screen.findByText('MDP-9 has no worktree any more - start it again from Tickets.'),
  ).toBeInTheDocument()
  expect(fetchMock.mock.calls.filter(([url]) => url === '/api/workspace/open/MDP-9')).toHaveLength(
    1,
  )
})

it('a tab closed elsewhere while the page shows it is not reopened', async () => {
  window.location.hash = '#/workspace/MDP-2'
  let tabs = view().tabs
  const fetchMock = stubFetch((url) =>
    url === '/api/workspace' ? jsonResponse(view({ tabs })) : jsonResponse({}),
  )
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <WorkspacePage />
    </QueryClientProvider>,
  )
  await findOpenTab('MDP-2')
  tabs = [ticketTab('MDP-1')]
  // A refetch, as the workspace.changed event from the other device causes.
  await act(async () => {
    await queryClient.invalidateQueries()
  })
  await waitFor(() => {
    expect(screen.queryByRole('button', { name: 'Workspace tabs: MDP-2' })).toBeNull()
  })
  expect(fetchMock.mock.calls.some(([url]) => url.startsWith('/api/workspace/open/'))).toBe(false)
})

it('asks before closing a tab even when no session is running, and a running Claude 2 too', async () => {
  const fetchMock = stubWorkspace(
    view({
      sessions: [session('MDP-1', { running: false }), session('MDP-2'), session('MDP-2~2')],
    }),
  )
  renderWithQuery(<WorkspacePage />)
  fireEvent.click(await findPicker())
  expect(await screen.findByRole('menuitem', { name: /^MDP-1/ })).toBeInTheDocument()
  // A mouse has the middle click, so the menu has no Close row.
  expect(screen.queryByRole('menuitem', { name: 'Close MDP-1' })).toBeNull()
  fireEvent(
    screen.getByRole('menuitem', { name: /^MDP-1/ }),
    new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }),
  )
  expect(await screen.findByText('Close MDP-1?')).toBeInTheDocument()
  expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
  fireEvent.click(screen.getByRole('button', { name: 'Close Claude 2' }))
  expect(
    await screen.findByText('Claude 2 is still running. Close it and stop it?'),
  ).toBeInTheDocument()
  expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false)
})

it('a ticket tab opens plan/plan.md in the Files view', async () => {
  stubFetch((url) => {
    if (url === '/api/workspace') {
      return jsonResponse(view())
    }
    if (url === '/api/workspace/tabs/MDP-1/files') {
      return jsonResponse([
        {
          id: 'docs',
          label: 'Docs - MDP-1',
          root: 'C:/wt/MDP-1/docs/MDP-1',
          paths: ['notes/a.md', 'plan/plan.md', 'ticket/ticket.md'],
          error: null,
        },
      ])
    }
    return jsonResponse({})
  })
  window.location.hash = '#/workspace/MDP-1'
  renderWithQuery(<WorkspacePage />)
  fireEvent.click(await screen.findByRole('tab', { name: 'Files' }))
  // The open file's path shows above it, next to its entry in the tree.
  expect(await screen.findAllByRole('button', { name: 'plan/plan.md' })).toHaveLength(1)
})

it('a file link from the chat opens the file in the Files view of that tab', async () => {
  const groups = [
    {
      id: 'docs',
      label: 'Docs - MDP-1',
      root: 'C:/wt/MDP-1/docs/MDP-1',
      paths: ['plan.md'],
      error: null,
    },
    { id: 'wt0', label: 'BE - Backend', root: 'C:/wt/MDP-1', paths: ['src/app.ts'], error: null },
  ]
  stubFetch((url) => {
    if (url === '/api/workspace') {
      return jsonResponse(view())
    }
    if (url === '/api/workspace/tabs/MDP-1/files') {
      return jsonResponse(groups)
    }
    if (url.startsWith('/api/workspace/tabs/MDP-1/files/content') && url.includes('src%2Fapp.ts')) {
      return jsonResponse({ kind: 'text', text: 'export const answer = 42' })
    }
    return jsonResponse({})
  })
  window.location.hash = '#/workspace/MDP-1'
  renderWithQuery(<WorkspacePage />)
  // Start on Changes, so the link has to switch the pane to Files.
  fireEvent.click(await screen.findByRole('tab', { name: 'Changes' }))
  await screen.findByTestId('workspace-left')
  act(() => {
    openWorkspaceFile('MDP-1', { group: 'wt0', path: 'src/app.ts', line: 1 })
  })
  // The viewer splits a line into highlighted pieces, so the pane's text is what to check.
  await waitFor(() => {
    expect(screen.getByTestId('workspace-left')).toHaveTextContent('export const answer = 42')
  })
  expect(screen.getByRole('tab', { name: 'Files' })).toHaveAttribute('aria-selected', 'true')
})

it('a failed workspace read shows the error and retries', async () => {
  let ok = false
  stubFetch((url) =>
    url === '/api/workspace' && !ok
      ? new Response('boom', { status: 500 })
      : jsonResponse(url === '/api/workspace' ? view() : {}),
  )
  renderWithQuery(<WorkspacePage />)
  expect(
    await screen.findByText(
      /^Could not load this page: The Workmate server hit an error \(500\)\..*server\.log/,
    ),
  ).toBeInTheDocument()
  ok = true
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  await waitFor(() => {
    expect(screen.queryByText(/Could not load this page/)).toBeNull()
  })
})

it('with no tabs open the page says how to start one and links to Tickets', async () => {
  stubWorkspace(view({ tabs: [], sessions: [] }))
  renderWithQuery(<WorkspacePage />)
  expect(
    await screen.findByText(
      'No open tabs. Start a ticket from Tickets, or open a folder from the ☰ menu',
    ),
  ).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Open Tickets' }))
  expect(window.location.hash).toBe('#/tickets')
})

it('below 1024px the workspace shows one pane at a time, Claude first, with a Files tab', async () => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query === '(max-width: 1023px)',
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  )
  window.location.hash = '#/workspace/MDP-1'
  stubWorkspace(view())
  renderWithQuery(<WorkspacePage />)
  fireEvent.click(await screen.findByRole('tab', { name: 'Files' }))
  expect(await screen.findByTestId('workspace-left')).toBeInTheDocument()
})

// A folder tab with one file, opened in the Files pane: the PC offers VS Code, a phone does not.
async function openFolderFile(
  render: typeof renderWithQuery,
): Promise<ReturnType<typeof stubFetch>> {
  const folderTab: WorkspaceTab = {
    id: 'claude',
    kind: 'terminal',
    folder: null,
    sessions: ['claude'],
  }
  const fetchMock = stubFetch((url) => {
    if (url === '/api/workspace') {
      return jsonResponse(view({ tabs: [folderTab], sessions: [session('claude')] }))
    }
    if (url === '/api/workspace/tabs/claude/files') {
      return jsonResponse([
        { id: 'repo', label: 'repo', root: 'C:/r', paths: ['README.md'], error: null },
      ])
    }
    return jsonResponse({})
  })
  render(<WorkspacePage />)
  fireEvent.click(await screen.findByRole('tab', { name: 'Files' }))
  // The first file opens on its own; its path shows above it.
  expect(await screen.findAllByRole('button', { name: 'README.md' })).toHaveLength(2)
  return fetchMock
}

it('VS Code opens the project with the file being viewed', async () => {
  const fetchMock = await openFolderFile(renderWithQuery)
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: /README\.md in VS Code/ }))
  await waitFor(() => {
    const call = fetchMock.mock.calls.find(([url]) => url === '/api/workspace/vscode')
    expect(call?.[1]?.body).toBe(
      JSON.stringify({ tabId: 'claude', group: 'repo', path: 'README.md', withProject: true }),
    )
  })
})

it('the Files buttons sit in the row of the pane tabs, saving a row', async () => {
  await openFolderFile(renderWithQuery)
  const row = screen.getByRole('tab', { name: 'Files' }).closest('[data-pane-header]')

  expect(row?.contains(screen.getByRole('button', { name: 'More actions' }))).toBe(true)
  expect(row?.contains(screen.getByRole('button', { name: 'Hide panel' }))).toBe(true)
})

it('a phone is not offered VS Code: it would open on the PC', async () => {
  await openFolderFile(renderRemote)
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
  expect(await screen.findByRole('menuitem', { name: 'Refresh' })).toBeInTheDocument()
  expect(screen.queryByRole('menuitem', { name: /VS Code/ })).toBeNull()
})

function onPhone(): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('max-width'),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }))
}

it('a phone with one Claude session puts + in the tab row instead of a session row', async () => {
  onPhone()
  window.location.hash = '#/workspace/MDP-1'
  stubWorkspace(view())
  renderWithQuery(<WorkspacePage />)
  const chat = await screen.findByRole('tab', { name: 'Chat' })
  const pane = within(screen.getByTestId('claude-session-MDP-1').parentElement ?? document.body)
  const add = pane.getByRole('button', { name: 'New Claude session' })
  expect(chat.closest('[data-pane-header]')?.contains(add)).toBe(true)
  expect(pane.queryByRole('group', { name: 'Claude sessions' })).not.toBeInTheDocument()
})

it('a phone with two Claude sessions keeps the session row to pick one', async () => {
  onPhone()
  window.location.hash = '#/workspace/MDP-2'
  stubWorkspace(view())
  renderWithQuery(<WorkspacePage />)
  await screen.findByRole('tab', { name: 'Chat' })
  const pane = within(screen.getByTestId('claude-session-MDP-2').parentElement ?? document.body)
  expect(pane.getByRole('group', { name: 'Claude sessions' })).toBeInTheDocument()
})

it('a phone picks the chat or any left tab from one row, with no pane toggle', async () => {
  onPhone()
  stubWorkspace(view())
  renderWithQuery(<WorkspacePage />)
  const chat = await screen.findByRole('tab', { name: 'Chat' })
  expect(chat).toHaveAttribute('aria-selected', 'true')
  expect(screen.getByRole('tab', { name: 'Teams' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Files' })).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole('tab', { name: 'Changes' }))
  const left = await screen.findByTestId('workspace-left')
  expect(screen.getByRole('tab', { name: 'Changes' })).toHaveAttribute('aria-selected', 'true')
  expect(within(left).queryByRole('button', { name: 'Claude' })).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole('tab', { name: 'Chat' }))
  await waitFor(() => {
    expect(screen.queryByTestId('workspace-left')).not.toBeInTheDocument()
  })
})

it('a phone folds the ticket bar into an info button in the pane tab row', async () => {
  onPhone()
  window.location.hash = '#/workspace/MDP-1'
  stubWorkspace(view())
  renderWithQuery(<WorkspacePage />)
  const chat = await screen.findByRole('tab', { name: 'Chat' })
  expect(screen.queryByTestId('ticket-info')).not.toBeInTheDocument()
  const info = within(
    screen.getByTestId('claude-session-MDP-1').parentElement ?? document.body,
  ).getByRole('button', { name: 'Show ticket details' })
  expect(chat.closest('[data-pane-header]')?.contains(info)).toBe(true)

  fireEvent.click(info)
  expect(await screen.findByTestId('ticket-info')).toBeInTheDocument()
  expect(
    within(screen.getByTestId('claude-session-MDP-1').parentElement ?? document.body).getByRole(
      'button',
      { name: 'Hide ticket details' },
    ),
  ).toHaveAttribute('aria-expanded', 'true')
})

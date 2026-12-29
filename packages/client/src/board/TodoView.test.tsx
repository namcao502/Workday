import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { TodoGroup } from '@workmate/core'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  jsonResponse,
  renderRemote,
  renderWithQuery,
  stubFetch,
  stubMatchMedia,
} from '../testSupport.js'
import { BoardPage } from './BoardPage.js'
import { boardOf, boardRow, ticketPr, workView } from './workTestSupport.js'

const ROWS = [boardRow('MDP-1', 'Alpha work'), boardRow('MDP-2', 'Beta work')]

const GROUPS: readonly TodoGroup[] = [
  {
    ticketKey: 'MDP-1',
    neededNow: true,
    items: [
      {
        kind: 'claudeWaiting',
        session: 'MDP-1',
        tab: 'MDP-1',
        ticketKey: 'MDP-1',
        wait: 'permission',
        title: null,
      },
      { kind: 'overdue', ticketKey: 'MDP-1', section: 'inProgress' },
    ],
  },
  {
    ticketKey: 'MDP-2',
    neededNow: false,
    items: [
      {
        kind: 'readyToTest',
        ticketKey: 'MDP-2',
        steps: ['Deployed to Dev', 'Ready to Test'],
        deploy: null,
      },
    ],
  },
]

function stubBackend(
  groups: readonly TodoGroup[],
  onPost: (url: string) => Response = () => jsonResponse({}),
) {
  return stubFetch((url, init) => {
    if (init?.method === 'POST') {
      return onPost(url)
    }
    if (url === '/api/work') {
      return jsonResponse(workView({ groups, attention: 1 }))
    }
    return jsonResponse(url === '/api/board' ? boardOf(ROWS) : {}, url === '/api/board' ? 200 : 500)
  })
}

// To do is a section on every view, open whenever it has an item.
async function openTodoView(): Promise<void> {
  await screen.findByTestId('board-todo')
}

beforeEach(() => {
  stubMatchMedia(false)
})

afterEach(() => {
  vi.unstubAllGlobals()
  window.location.hash = ''
})

it('todo view lists needed-now groups first with their actions', async () => {
  stubBackend(GROUPS)
  renderWithQuery(<BoardPage />)
  expect(await screen.findByRole('region', { name: 'To do (2)' })).toBeInTheDocument()
  expect(screen.queryByRole('radio', { name: /^To do/ })).toBeNull()
  const titles = (
    await screen.findAllByText(/Claude needs your permission|on dev now|dev PR merged/)
  ).map((node) => node.textContent)
  expect(titles).toEqual(['Claude needs your permission', 'dev PR merged'])
  expect(screen.getByRole('button', { name: 'Open' })).toBeInTheDocument()
  expect(
    screen.getByRole('button', { name: '-> Deployed to Dev -> Ready to Test' }),
  ).toBeInTheDocument()
})

it('ready to test asks first and shows the outcome', async () => {
  const fetchMock = stubBackend(GROUPS, () => jsonResponse({ status: 'moved' }))
  renderWithQuery(<BoardPage />)
  await openTodoView()
  fireEvent.click(
    await screen.findByRole('button', { name: '-> Deployed to Dev -> Ready to Test' }),
  )
  expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Move' }))
  expect(await screen.findByText('MDP-2 moved to Ready to Test')).toBeInTheDocument()
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/work/ready-to-test/MDP-2',
    expect.objectContaining({ method: 'POST' }),
  )
})

it('remote shows open on claude waiting', async () => {
  stubBackend(GROUPS)
  renderRemote(<BoardPage />)
  await openTodoView()
  expect(await screen.findByText('Claude needs your permission')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Open' })).toBeInTheDocument()
})

it("a teams to-do opens the ticket's Teams view", async () => {
  const teamsGroup: TodoGroup = {
    ticketKey: 'MDP-1',
    neededNow: true,
    items: [
      {
        kind: 'teamsMessage',
        ticketKey: 'MDP-1',
        item: {
          title: 'Team > Chan',
          senderName: 'Minh',
          sentAt: '2026-11-01T08:00:00Z',
          mentionsMe: true,
          conversationId: 'c1',
          ticketKey: 'MDP-1',
          conversationKey: 'k1',
          chatId: null,
        },
      },
    ],
  }
  stubBackend([teamsGroup])
  renderWithQuery(<BoardPage />)
  await openTodoView()
  expect(await screen.findByText('Team > Chan: Minh')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Open' }))
  expect(window.location.hash).toBe('#/workspace/MDP-1?teams=c1')
})

it('Seen on a teams to-do marks the conversation read', async () => {
  const teamsGroup: TodoGroup = {
    ticketKey: 'MDP-1',
    neededNow: true,
    items: [
      {
        kind: 'teamsMessage',
        ticketKey: 'MDP-1',
        item: {
          title: 'Team > Chan',
          senderName: 'Minh',
          sentAt: '2026-11-01T08:00:00Z',
          mentionsMe: true,
          conversationId: 'c1',
          ticketKey: 'MDP-1',
          conversationKey: 'k1',
          chatId: null,
        },
      },
    ],
  }
  const posted: string[] = []
  stubBackend([teamsGroup], (url) => {
    posted.push(url)
    return jsonResponse({ ok: true })
  })
  renderWithQuery(<BoardPage />)
  await openTodoView()
  fireEvent.click(await screen.findByRole('button', { name: 'Seen' }))
  await waitFor(() => {
    expect(posted).toEqual(['/api/teams/MDP-1/seen'])
  })
})

const JIRA_GROUP: TodoGroup = {
  ticketKey: 'MDP-1',
  neededNow: false,
  items: [
    {
      kind: 'jiraUpdated',
      ticketKey: 'MDP-1',
      section: 'inProgress',
      fields: ['summary'],
      changedBy: 'Minh',
    },
  ],
}

it('TodoView jiraUpdated shows Seen and View changes', async () => {
  const content = {
    summary: 'S',
    description: '',
    attachments: '',
    dueDate: null,
    eta: null,
    devPriority: null,
  }
  const fetchMock = stubFetch((url, init) => {
    if (url === '/api/work') {
      return jsonResponse(workView({ groups: [JIRA_GROUP], attention: 1 }))
    }
    if (url === '/api/board') {
      return jsonResponse(boardOf(ROWS))
    }
    if (url === '/api/tickets/MDP-1/update') {
      const update = {
        fields: ['summary'],
        viewed: content,
        current: content,
        changedBy: null,
        changedAt: null,
      }
      return jsonResponse({ update })
    }
    return init?.method === 'POST' ? jsonResponse({ ok: true }) : jsonResponse({}, 500)
  })
  renderWithQuery(<BoardPage />)
  await openTodoView()
  expect(await screen.findByRole('button', { name: 'View changes' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Seen' }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/tickets/MDP-1/update/viewed',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ shown: content }) }),
    )
  })
})

const DB_GROUP: TodoGroup = {
  ticketKey: 'MDP-1',
  neededNow: true,
  items: [
    {
      kind: 'dbReview',
      ticketKey: 'MDP-1',
      approval: {
        ticketKey: 'MDP-1',
        conversationKey: 'k9',
        channelId: 'ch1',
        approverName: 'Minh',
        approvedAt: '2026-11-01T08:00:00Z',
        sql: 'ALTER TABLE X ADD Y INT',
      },
    },
  ],
}

it('TodoRow dbReview copies the SQL to the clipboard', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  stubBackend([DB_GROUP])
  renderWithQuery(<BoardPage />)
  await openTodoView()
  expect(await screen.findByText(/DB change approved by Minh/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Copy SQL' }))
  await waitFor(() => {
    expect(writeText).toHaveBeenCalledWith('ALTER TABLE X ADD Y INT')
  })
  expect(await screen.findByText('SQL copied')).toBeInTheDocument()
})

it('TodoRow dbReview Done posts the conversation key', async () => {
  const fetchMock = stubBackend([DB_GROUP], () => jsonResponse({ ok: true }))
  renderWithQuery(<BoardPage />)
  await openTodoView()
  fireEvent.click(await screen.findByRole('button', { name: 'Done' }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/teams/db-review/done',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ conversationKey: 'k9' }) }),
    )
  })
})

const QC_BUG_GROUP: TodoGroup = {
  ticketKey: 'MDP-1',
  neededNow: true,
  items: [{ kind: 'qcBug', ticketKey: 'MDP-9', parentKey: 'MDP-1' }],
}

it('TodoView qcBug shows Fix and calls the fix action', async () => {
  const fetchMock = stubBackend([QC_BUG_GROUP], () => jsonResponse({ ok: true }))
  renderWithQuery(<BoardPage />)
  await openTodoView()
  expect(await screen.findByText('MDP-9: QC bug on MDP-1')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Fix' }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/work/bugs/MDP-9/fix',
      expect.objectContaining({ method: 'POST' }),
    )
  })
})

it('TodoView qcBug names the parent when its worktree is missing', async () => {
  stubBackend([QC_BUG_GROUP], () =>
    jsonResponse({ ok: false, error: { code: 'parentWorktreeMissing', parentKey: 'MDP-1' } }, 409),
  )
  renderWithQuery(<BoardPage />)
  await openTodoView()
  fireEvent.click(await screen.findByRole('button', { name: 'Fix' }))
  expect(await screen.findByText(/MDP-1 has no worktree yet/)).toBeInTheDocument()
})

it('TodoView qcBugReply shows Reply and navigates to the parent thread', async () => {
  const fix = {
    bugKey: 'MDP-9',
    parentKey: 'MDP-1',
    summary: 'Broken',
    description: '',
    pullRequests: [],
    draftWrittenAt: '2026-11-01T08:00:00Z',
  }
  stubBackend([
    {
      ticketKey: 'MDP-1',
      neededNow: true,
      items: [{ kind: 'qcBugReply', ticketKey: 'MDP-9', parentKey: 'MDP-1', fix }],
    },
  ])
  renderWithQuery(<BoardPage />)
  await openTodoView()
  expect(await screen.findByText(/MDP-9 is fixed - answer QC on MDP-1/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Reply' }))
  expect(window.location.hash).toBe('#/workspace/MDP-1?teams=')
})

const COMMENTS_GROUP: TodoGroup = {
  ticketKey: 'MDP-1',
  neededNow: false,
  items: [{ kind: 'prComments', ticketKey: 'MDP-1', count: 2, url: 'https://ado.example/pr/1' }],
}

it('TodoView prComments shows View PR and Seen, and Seen clears the alert', async () => {
  const fetchMock = stubBackend([COMMENTS_GROUP], () => jsonResponse({ ok: true }))
  renderWithQuery(<BoardPage />)
  await openTodoView()
  expect(await screen.findByRole('link', { name: 'View PR' })).toHaveAttribute(
    'href',
    'https://ado.example/pr/1',
  )
  fireEvent.click(screen.getByRole('button', { name: 'Seen' }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/work/comments/MDP-1/seen',
      expect.objectContaining({ method: 'POST' }),
    )
  })
})

it('the To do section stays in sight on every view, its items shown from the first one, never folded', async () => {
  stubBackend([COMMENTS_GROUP])
  const first = renderWithQuery(<BoardPage />)
  const section = await screen.findByTestId('board-todo')
  expect(within(section).getByText('To do (1)')).toBeInTheDocument()
  expect(await within(section).findByRole('link', { name: 'View PR' })).toBeInTheDocument()
  expect(within(section).queryByRole('button', { name: /^To do/ })).toBeNull()
  fireEvent.click(await screen.findByRole('radio', { name: /^Done/ }))
  expect(screen.getByTestId('board-todo')).toBeInTheDocument()
  first.unmount()
  stubBackend([])
  renderWithQuery(<BoardPage />)
  expect(await screen.findByText('Nothing to do')).toBeInTheDocument()
  expect(within(screen.getByTestId('board-todo')).queryByRole('button')).toBeNull()
})

it('a ticket QC sent back is handed to its Claude, and a review already asked for is marked in the dialog', async () => {
  const group: TodoGroup = {
    ticketKey: 'MDP-1',
    neededNow: true,
    items: [
      { kind: 'returned', ticketKey: 'MDP-1', status: 'QA Failed' },
      { kind: 'prWaiting', ticketKey: 'MDP-1', days: 4, due: 'dueSoon', prs: [] },
    ],
  }
  const fetchMock = stubBackend([group], () => jsonResponse({ ok: true }))
  renderWithQuery(<BoardPage />)
  expect(await screen.findByText('QC sent it back: QA Failed')).toBeInTheDocument()
  expect(screen.getByText('Waiting for a review for 4 workday(s) - due soon')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Have Claude fix it' }))
  fireEvent.click(screen.getByRole('button', { name: 'Remind' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Already reminded' }))
  await waitFor(() => {
    const posted = fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')
    expect(posted.map(([url]) => url)).toEqual([
      '/api/work/returned/MDP-1/fix',
      '/api/work/nudges/MDP-1',
    ])
  })
})

function waitingGroup(key: string, days: number): TodoGroup {
  return {
    ticketKey: key,
    neededNow: false,
    items: [{ kind: 'prWaiting', ticketKey: key, days, due: 'none', prs: [ticketPr('main')] }],
  }
}

it('reviews with no due date near share one row, and one message reminds of the picked ones', async () => {
  const fetchMock = stubBackend([waitingGroup('MDP-1', 9), waitingGroup('MDP-2', 4)], () =>
    jsonResponse({ ok: true }),
  )
  renderWithQuery(<BoardPage />)
  expect(await screen.findByText('2 more tickets wait for a review')).toBeInTheDocument()
  expect(screen.getByText('The longest wait is 9 workday(s)')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Remind' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Show' }))
  expect(screen.getAllByRole('button', { name: 'Remind' })).toHaveLength(2)

  fireEvent.click(screen.getByRole('button', { name: 'One message for all' }))
  const dialog = await screen.findByRole('dialog')
  fireEvent.click(within(dialog).getByRole('checkbox', { name: /^MDP-2/ }))
  expect(dialog.querySelector('p')?.textContent).not.toContain('MDP-2')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Mark 1 as reminded' }))
  await waitFor(() => {
    const posted = fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')
    expect(posted.map(([url]) => url)).toEqual(['/api/work/nudges/MDP-1'])
  })
})

it('a leftover PR can be ignored', async () => {
  const group: TodoGroup = {
    ticketKey: 'MDP-1',
    neededNow: false,
    items: [{ kind: 'prLeftover', ticketKey: 'MDP-1', prs: [ticketPr('dev')] }],
  }
  const fetchMock = stubBackend([group], () => jsonResponse({ ok: true }))
  renderWithQuery(<BoardPage />)
  expect(await screen.findByRole('link', { name: 'View PR' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Ignore' }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/work/leftovers/MDP-1',
      expect.objectContaining({ method: 'POST' }),
    )
  })
})

it('a review to wait for can be ignored', async () => {
  const fetchMock = stubBackend([waitingGroup('MDP-1', 9)], () => jsonResponse({ ok: true }))
  renderWithQuery(<BoardPage />)
  fireEvent.click(await screen.findByRole('button', { name: 'Ignore' }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/work/leftovers/MDP-1',
      expect.objectContaining({ method: 'POST' }),
    )
  })
})

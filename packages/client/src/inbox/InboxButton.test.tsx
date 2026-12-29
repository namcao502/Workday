import { fireEvent, screen, waitFor } from '@testing-library/react'
import type { ChatRequest, SessionView, WorkspaceTab } from '@workmate/core'
import { afterEach, expect, it, vi } from 'vitest'
import { jsonResponse, renderWithQuery, stubFetch, type FetchMock } from '../testSupport.js'
import { InboxButton } from './InboxButton.js'

afterEach(() => {
  vi.unstubAllGlobals()
  window.location.hash = ''
})

const tab = (id: string, sessions: readonly string[]): WorkspaceTab => ({
  id,
  kind: 'ticket',
  folder: null,
  sessions,
})
const session = (name: string, wait: SessionView['wait']): SessionView => ({
  name,
  running: true,
  working: wait !== 'finished',
  wait,
  title: null,
  named: false,
})
const PERMISSION: ChatRequest = {
  id: 'r1',
  kind: 'permission',
  toolName: 'Bash',
  detail: 'git push',
  questions: [],
  canAlwaysAllow: false,
}

function stub(sessions: readonly SessionView[], agent: readonly object[] = []): FetchMock {
  let answered = false
  return stubFetch((url, init) => {
    if (init?.method === 'POST') {
      answered = true
      return url.startsWith('/api/autopilot')
        ? jsonResponse({ requests: [], log: [] })
        : jsonResponse({ ok: true })
    }
    if (url === '/api/workspace') {
      return jsonResponse({
        configured: true,
        tabs: [tab('MDP-1', ['MDP-1', 'MDP-1~2']), tab('MDP-2', ['MDP-2'])],
        sessions: answered ? [] : sessions,
        starting: [],
        recentFolders: [],
      })
    }
    if (url === '/api/autopilot') {
      return jsonResponse({ requests: agent, log: [] })
    }
    return url.includes('/sessions/')
      ? jsonResponse({ messages: [], requests: answered ? [] : [PERMISSION] })
      : jsonResponse({}, 404)
  })
}

it('stays away while nothing waits; a finished turn is not a question', async () => {
  const fetchMock = stub([session('MDP-2', 'finished')])
  renderWithQuery(<InboxButton />)
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith('/api/workspace', expect.anything())
  })
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})

it('answers a permission of another ticket without opening it', async () => {
  const fetchMock = stub([session('MDP-1~2', 'permission')])
  renderWithQuery(<InboxButton />)
  fireEvent.click(await screen.findByRole('button', { name: 'Waiting for you: 1' }))
  expect(screen.getByRole('heading', { name: 'MDP-1 - Claude 2' })).toBeInTheDocument()
  expect(await screen.findByText('git push')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Allow' }))
  expect(await screen.findByText('Nothing is waiting for you.')).toBeInTheDocument()
  const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')
  expect(post?.[0]).toBe('/api/workspace/sessions/MDP-1~2/requests/r1')
  expect(post?.[1]?.body).toBe(JSON.stringify({ kind: 'allow', always: false }))
})

it('opens the chat of a waiting session', async () => {
  stub([session('MDP-2', 'question')])
  renderWithQuery(<InboxButton />)
  fireEvent.click(await screen.findByRole('button', { name: 'Waiting for you: 1' }))
  fireEvent.click(screen.getByRole('button', { name: 'Open chat' }))
  expect(window.location.hash).toBe('#/workspace/MDP-2/MDP-2')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it("lists the agent's requests that ask, not the queued ones", async () => {
  const request = { ticketKey: 'MDP-9', action: 'pushBranch', at: '2026-12-23T10:00:00Z' }
  const fetchMock = stub(
    [],
    [
      { ...request, id: 4, status: 'asked' },
      { ...request, id: 5, status: 'queued' },
    ],
  )
  renderWithQuery(<InboxButton />)
  fireEvent.click(await screen.findByRole('button', { name: 'Waiting for you: 1' }))
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
  await waitFor(() => {
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/autopilot/requests/4/approve')).toBe(
      true,
    )
  })
})

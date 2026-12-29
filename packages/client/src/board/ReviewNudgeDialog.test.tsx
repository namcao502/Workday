import { fireEvent, screen, waitFor } from '@testing-library/react'
import type { ReviewWait } from '@workmate/core'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  jsonResponse,
  renderWithQuery,
  settingsView,
  stubFetch,
  type FetchMock,
} from '../testSupport.js'
import { ReviewNudgeDialog } from './ReviewNudgeDialog.js'
import { ticketPr } from './workTestSupport.js'

const WAIT: ReviewWait = { ticketKey: 'MDP-1', days: 5, due: 'none', prs: [ticketPr('main')] }
const OPTION = { id: 'c1', label: 'Team > Chan', kind: 'channel', posted: true }
const THREAD = {
  state: 'thread',
  options: [OPTION],
  conversationId: 'c1',
  thread: { conversationId: 'c1', rootId: 'm1', messages: [], isChat: false },
  myId: '8:orgid:me',
  people: [{ mri: '8:orgid:lead', displayName: 'Minh Tran' }],
  deepLink: 'https://teams.example/l/1',
  pending: [],
  bugReplies: [],
}

function stub(teams: unknown, reply: unknown = { ok: true, id: 'x' }): FetchMock {
  return stubFetch((url, init) => {
    if (init?.method === 'POST') {
      return jsonResponse(url.includes('/api/teams/') ? reply : { ok: true })
    }
    if (url === '/api/settings') {
      const { config } = settingsView()
      const withLead = { ...config, teams: { ...config.teams, postLeadName: 'Minh' } }
      return jsonResponse(settingsView({ config: withLead }))
    }
    return jsonResponse(url.startsWith('/api/teams/MDP-1') ? teams : {})
  })
}

const posted = (mock: FetchMock): readonly string[] =>
  mock.mock.calls.filter(([, init]) => init?.method === 'POST').map(([url]) => url)

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn() // jsdom has none
})

afterEach(() => {
  vi.unstubAllGlobals()
})

it('Send posts the prepared reminder in the thread, marks the ticket and closes', async () => {
  const mock = stub(THREAD)
  const onClose = vi.fn()
  renderWithQuery(<ReviewNudgeDialog wait={WAIT} onClose={onClose} />)
  const editor = await screen.findByRole('textbox', { name: /Team > Chan/ })
  await waitFor(() => {
    expect(editor.querySelector('span[data-mention="0"]')).not.toBeNull()
  })
  expect(posted(mock)).toEqual([])
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await waitFor(() => {
    expect(onClose).toHaveBeenCalled()
  })
  expect(posted(mock)).toEqual(['/api/teams/MDP-1/reply', '/api/work/nudges/MDP-1'])
})

it('a message Teams refused leaves the dialog open and the ticket unmarked', async () => {
  const mock = stub(THREAD, { ok: false, error: { code: 'teamsFailed' } })
  const onClose = vi.fn()
  renderWithQuery(<ReviewNudgeDialog wait={WAIT} onClose={onClose} />)
  await screen.findByRole('textbox', { name: /Team > Chan/ })
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  expect(await screen.findByText(/Teams request failed/i)).toBeInTheDocument()
  expect(onClose).not.toHaveBeenCalled()
  expect(posted(mock)).toEqual(['/api/teams/MDP-1/reply'])
})

it('a ticket without a post offers the message to copy', async () => {
  stub({
    state: 'notPosted',
    options: [{ ...OPTION, posted: false }],
    channelId: 'c1',
    draft: { subject: '', body: '', bodyHtml: '', lead: null },
    posted: false,
    people: [],
    pending: [],
    bugReplies: [],
  })
  renderWithQuery(<ReviewNudgeDialog wait={WAIT} onClose={() => undefined} />)
  expect(await screen.findByText(/has no post here yet/)).toBeInTheDocument()
  expect(screen.getByText(/pullrequest\/7/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument()
})

import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { BugReply, TeamsMessage, TeamsReadView } from '@workmate/core'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { jsonResponse, renderWithQuery, settingsView, stubFetch } from '../../testSupport.js'
import { ticketPr, workView } from '../../board/workTestSupport.js'
import { TeamsView } from './TeamsView.js'

const REPLY: BugReply = {
  fix: {
    bugKey: 'MDP-9',
    parentKey: 'MDP-1',
    summary: 'Broken',
    description: '',
    pullRequests: [],
    draftWrittenAt: '2026-11-01T08:00:00Z',
  },
  replyHtml: '<p><span data-mention="0">@Lan</span>, fixed MDP-9</p>',
  mentions: [{ text: '@Lan', mri: '8:orgid:lan', displayName: 'Lan Pham' }],
}

const MESSAGE: TeamsMessage = {
  id: 'm1',
  senderId: '8:orgid:me',
  senderName: 'Minh Tran',
  sentAt: '2026-11-01T08:00:00Z',
  content: 'hello',
  isPlainText: true,
  subject: null,
  editedAt: null,
  mentionMris: {},
  hasFiles: false,
  reactions: [],
  rootMessageId: null,
  files: [],
}

function thread(bugReplies: readonly BugReply[]): TeamsReadView {
  return {
    state: 'thread',
    options: [{ id: 'c1', label: 'Team > Chan', kind: 'channel', posted: true }],
    conversationId: 'c1',
    thread: { conversationId: 'c1', rootId: 'm1', messages: [MESSAGE], isChat: false },
    myId: '8:orgid:me',
    people: [],
    deepLink: 'https://teams.example/l/1',
    pending: [],
    bugReplies,
  }
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn() // jsdom has none
})

afterEach(() => {
  vi.unstubAllGlobals()
})

it('TeamsBugReplyCard Use reply fills the composer with the reply and its mention', async () => {
  const fetchMock = stubFetch(() => jsonResponse(thread([REPLY])))
  renderWithQuery(<TeamsView ticket="MDP-1" conversation="" firstSession="MDP-1" visible />)
  expect(await screen.findByText('Answer QC for MDP-9')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Use reply' }))
  const editor = screen.getByRole('textbox', { name: /Team > Chan/ })
  await waitFor(() => {
    expect(editor.textContent).toBe('@Lan, fixed MDP-9')
  })
  expect(editor.querySelector('span[data-mention="0"]')).not.toBeNull()
  expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)
})

it('a ticket waiting for a review offers the reminder, with the lead tagged, and Reminded ends it', async () => {
  const lead = { mri: '8:orgid:lead', displayName: 'Minh Tran' }
  const waiting = {
    kind: 'prWaiting',
    ticketKey: 'MDP-1',
    days: 3,
    due: 'none',
    prs: [ticketPr('main')],
  } as const
  const fetchMock = stubFetch((url) => {
    if (url === '/api/work') {
      const groups = [{ ticketKey: 'MDP-1', neededNow: false, items: [waiting] }]
      return jsonResponse(workView({ groups }))
    }
    if (url === '/api/settings') {
      const { config } = settingsView()
      const teams = { ...config.teams, postLeadName: 'Minh' }
      return jsonResponse(settingsView({ config: { ...config, teams } }))
    }
    return jsonResponse(url.startsWith('/api/teams') ? { ...thread([]), people: [lead] } : {})
  })
  renderWithQuery(<TeamsView ticket="MDP-1" conversation="" firstSession="MDP-1" visible />)
  const card = await screen.findByTestId('teams-review-nudge')
  expect(card.textContent).toContain('PR MDP-1')
  await waitFor(() => {
    expect(card.textContent).toContain('@Minh')
  })
  fireEvent.click(within(card).getByRole('button', { name: 'Use reply' }))
  const editor = screen.getByRole('textbox', { name: /Team > Chan/ })
  await waitFor(() => {
    expect(editor.querySelector('span[data-mention="0"]')).not.toBeNull()
  })
  const posted = (): readonly string[] =>
    fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST').map(([url]) => url)
  expect(posted()).toEqual([])
  fireEvent.click(within(card).getByRole('button', { name: 'Already reminded' }))
  await waitFor(() => {
    expect(posted()).toEqual(['/api/work/nudges/MDP-1'])
  })
})

it('a thread without bugReplies renders no bug reply card', async () => {
  stubFetch(() => jsonResponse(thread([])))
  renderWithQuery(<TeamsView ticket="MDP-1" conversation="" firstSession="MDP-1" visible />)
  expect(await screen.findByText('hello')).toBeInTheDocument()
  expect(screen.queryByText(/Answer QC for/)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Use reply' })).not.toBeInTheDocument()
})

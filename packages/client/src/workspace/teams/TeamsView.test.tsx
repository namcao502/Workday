import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import type { TeamsMessage, TeamsReadView } from '@workmate/core'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { jsonResponse, renderWithQuery, stubFetch, type FetchMock } from '../../testSupport.js'
import { TeamsMessageRow } from './TeamsMessageRow.js'
import { PaneToolbarSlot } from '../paneToolbar.js'
import { teamsDrafts, teamsEditing } from './teamsDrafts.js'
import { TeamsView } from './TeamsView.js'
import { UndoHost } from '../../ui/UndoHost.js'

const AMS = 'https://eu-api.asm.skype.com/v1/objects/0-abc/views/imgo'

function message(overrides: Partial<TeamsMessage> = {}): TeamsMessage {
  return {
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
    ...overrides,
  }
}

function thread(messages: readonly TeamsMessage[], pending: readonly string[] = []): TeamsReadView {
  return {
    state: 'thread',
    options: [{ id: 'c1', label: 'Team > Chan', kind: 'channel', posted: true }],
    conversationId: 'c1',
    thread: { conversationId: 'c1', rootId: 'm1', messages, isChat: false },
    myId: '8:orgid:me',
    people: [],
    deepLink: 'https://teams.example/l/1',
    pending,
    bugReplies: [],
  }
}

function posts(fetchMock: FetchMock): string[] {
  return fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST').map(([url]) => url)
}

function renderView(): void {
  renderWithQuery(<TeamsView ticket="MDP-1" conversation="" firstSession="MDP-1" visible />)
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn() // jsdom has none
})

afterEach(() => {
  teamsEditing.forget('MDP-1')
  teamsDrafts.forget('MDP-1:c1:edit:m1')
  teamsDrafts.forget('MDP-1:c1:reply')
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('teams view shows the sign-in panel when signed out', async () => {
  const fetchMock = stubFetch((url) =>
    url.startsWith('/api/teams/signin')
      ? jsonResponse({ ok: true })
      : jsonResponse({ state: 'signedOut', pending: [] }),
  )
  renderView()
  fireEvent.click(await screen.findByRole('button', { name: 'Sign in to Teams' }))
  await waitFor(() => {
    expect(posts(fetchMock)).toContain('/api/teams/signin')
  })
})

it('teams view polls again while searching', async () => {
  const fetchMock = stubFetch(() => jsonResponse({ state: 'searching', options: [], pending: [] }))
  vi.useFakeTimers({ shouldAdvanceTime: true })
  renderView()
  expect(await screen.findByText('Looking for an older post...')).toBeInTheDocument()
  const before = fetchMock.mock.calls.length
  await act(async () => {
    await vi.advanceTimersByTimeAsync(5100)
  })
  expect(fetchMock.mock.calls.length).toBeGreaterThan(before)
})

it('message row sanitizes html and routes AMS images through the proxy, no popup', () => {
  const content = `<p>hi<script>alert(1)</script></p><img itemtype="http://schema.skype.com/AMSImage" src="${AMS}">`
  const open = vi.spyOn(window, 'open').mockReturnValue(null)
  const { container } = renderWithQuery(
    <TeamsMessageRow
      message={message({ content, isPlainText: false })}
      myId="x"
      timeZone="UTC"
      locked={false}
      onReact={() => undefined}
      onAskClaude={() => undefined}
      onEdit={() => undefined}
      onDelete={() => undefined}
    />,
  )
  expect(container.querySelector('script')).toBeNull()
  const image = container.querySelector('.teams-content img')
  expect(image?.getAttribute('src')).toBe(`/api/teams/image?url=${encodeURIComponent(AMS)}`)
  fireEvent.click(image as Element)
  // The image opens in the in-app viewer (TeamsThread), never in a new window.
  expect(open).not.toHaveBeenCalled()
})

it('own message shows edit and delete; delete asks first', async () => {
  const fetchMock = stubFetch((url) =>
    url.startsWith('/api/teams/MDP-1/delete')
      ? jsonResponse({ ok: true, id: null })
      : jsonResponse(thread([message()])),
  )
  renderView()
  expect(await screen.findByRole('button', { name: 'Edit' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
  expect(posts(fetchMock)).toHaveLength(0)
  const dialogDelete = screen.getAllByRole('button', { name: 'Delete' }).at(-1) as HTMLElement
  fireEvent.click(dialogDelete)
  await waitFor(() => {
    expect(posts(fetchMock)).toContain('/api/teams/MDP-1/delete')
  })
})

it('a reaction press locks the reactions until the request ends', async () => {
  let release: (response: Response) => void = () => undefined
  const pendingReply = new Promise<Response>((resolve) => {
    release = resolve
  })
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) =>
      url.startsWith('/api/teams/MDP-1/react')
        ? pendingReply
        : Promise.resolve(jsonResponse(thread([message({ senderId: 'other' })]))),
    ),
  )
  renderView()
  // Behind their own button, so a press meant for Ask Claude or Edit cannot send one.
  const add = await screen.findByRole('button', { name: 'Add a reaction' })
  expect(screen.queryByRole('button', { name: 'React like' })).toBeNull()
  fireEvent.click(add)
  fireEvent.click(screen.getByRole('button', { name: 'React like' }))
  expect(screen.queryByRole('button', { name: 'React like' })).toBeNull()
  fireEvent.click(add)
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'React heart' })).toBeDisabled()
  })
  release(jsonResponse({ ok: true, id: null }))
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'React heart' })).toBeEnabled()
  })
})

it('opening a pending conversation marks it seen', async () => {
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  const fetchMock = stubFetch((url) =>
    url.startsWith('/api/teams/MDP-1/seen')
      ? jsonResponse({ ok: true })
      : jsonResponse(thread([message()], ['c1'])),
  )
  renderView()
  await waitFor(() => {
    expect(posts(fetchMock)).toContain('/api/teams/MDP-1/seen')
  })
})

it('Ctrl+F with a word selected in the thread opens the find bar with it', async () => {
  stubFetch(() => jsonResponse(thread([message({ content: 'deploy is blocked on review' })])))
  renderView()
  const body = await screen.findByText('deploy is blocked on review')
  const text = body.firstChild
  if (text === null) {
    throw new Error('no text node')
  }
  const range = document.createRange()
  range.setStart(text, 10)
  range.setEnd(text, 17)
  window.getSelection()?.removeAllRanges()
  window.getSelection()?.addRange(range)
  fireEvent.keyDown(window, { key: 'f', ctrlKey: true })
  expect(screen.getByRole('textbox', { name: 'Find in this file' })).toHaveValue('blocked')
})

it('in a pane, the conversation and its buttons sit in the pane tab row', async () => {
  stubFetch((url) =>
    url.includes('/analysis') ? jsonResponse({ kind: 'none' }) : jsonResponse(thread([message()])),
  )
  const slot = document.createElement('div')
  document.body.appendChild(slot)
  renderWithQuery(
    <PaneToolbarSlot.Provider value={slot}>
      <TeamsView ticket="MDP-1" conversation="" firstSession="MDP-1" visible />
    </PaneToolbarSlot.Provider>,
  )
  const refresh = await screen.findByRole('button', { name: 'Refresh' })
  expect(slot.contains(refresh)).toBe(true)
  expect(slot.contains(screen.getByRole('button', { name: /Team > Chan/ }))).toBe(true)
  slot.remove()
})

it('an edit left half-way is open again with its text; Cancel drops it', async () => {
  stubFetch(() => jsonResponse(thread([message()])))
  teamsEditing.keep('MDP-1', 'm1')
  renderView()
  const editor = await screen.findByRole('textbox', { name: 'Edit message' })
  expect(editor.textContent).toBe('hello')
  editor.textContent = 'hello again'
  fireEvent.input(editor)
  cleanup()

  renderView()
  const reopened = await screen.findByRole('textbox', { name: 'Edit message' })
  expect(reopened.textContent).toBe('hello again')
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('textbox', { name: 'Edit message' })).not.toBeInTheDocument()
  expect(teamsEditing.read('MDP-1')).toBeNull()
  expect(teamsDrafts.read('MDP-1:c1:edit:m1')).toBeNull()
})

it('a prepared reply that takes the place of typed text can be undone', async () => {
  const view = thread([message()])
  const fix = { bugKey: 'MDP-9' }
  stubFetch(() =>
    jsonResponse({ ...view, bugReplies: [{ fix, replyHtml: '<p>prepared</p>', mentions: [] }] }),
  )
  renderWithQuery(
    <>
      <TeamsView ticket="MDP-1" conversation="" firstSession="MDP-1" visible />
      <UndoHost />
    </>,
  )
  const editor = await screen.findByRole('textbox', { name: /^Post:/ })
  editor.textContent = 'my own words'
  fireEvent.input(editor)
  fireEvent.click(screen.getByRole('button', { name: 'Use reply' }))
  expect(screen.getByRole('textbox', { name: /^Post:/ })).toHaveTextContent('prepared')
  fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
  await waitFor(() => {
    expect(screen.getByRole('textbox', { name: /^Post:/ })).toHaveTextContent('my own words')
  })
})

it('on a touch screen a button on the message opens its actions', async () => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('coarse'),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }))
  const fetchMock = stubFetch(() => jsonResponse(thread([message()])))
  const onAsked = vi.fn()
  renderWithQuery(
    <TeamsView ticket="MDP-1" conversation="" firstSession="MDP-1" visible onAsked={onAsked} />,
  )
  const more = await screen.findByRole('button', { name: 'Message actions' })
  expect(screen.queryByRole('button', { name: 'Ask Claude' })).toBeNull()
  fetchMock.mockImplementation((_url, init) =>
    Promise.resolve(jsonResponse(init?.method === 'POST' ? { ok: true } : thread([message()]))),
  )
  fireEvent.click(more)
  fireEvent.click(screen.getByRole('button', { name: 'Ask Claude' }))
  expect(screen.queryByRole('button', { name: 'Ask Claude' })).toBeNull()
  await waitFor(() => {
    expect(onAsked).toHaveBeenCalled()
  })
})

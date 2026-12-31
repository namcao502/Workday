import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { ChatMessage, ChatView as ChatData } from '@workmate/core'
import { afterEach, expect, it, vi } from 'vitest'
import { jsonResponse, renderWithQuery, stubFetch, type FetchMock } from '../testSupport.js'
import { chatDrafts } from './chatDrafts.js'
import { ChatView } from './ChatView.js'
import { OPEN_FILE_EVENT } from './fileLinks.js'
import { QueryClient } from '@tanstack/react-query'
import { menuItemsFor, menuTargetOf } from '../ui/contextMenu.js'
import { runMenuItem } from '../ui/contextMenuActions.js'

afterEach(() => {
  vi.unstubAllGlobals()
  chatDrafts.forget('claude')
})

function tool(id: number): ChatMessage {
  return {
    id,
    role: 'tool',
    text: null,
    toolName: 'Read',
    toolDetail: `f${String(id)}.ts`,
    isError: false,
    at: null,
    uuid: null,
    status: null,
    output: null,
    edit: null,
    todos: null,
    isImage: false,
  }
}

function chatData(overrides: Partial<ChatData> = {}): ChatData {
  return {
    messages: [],
    transcript: 'a.jsonl',
    hasMore: false,
    working: false,
    background: [],
    stopHooks: 0,
    updatingTo: null,
    requests: [],
    running: false,
    mode: 'default',
    model: null,
    effort: null,
    waiting: [],
    contextTokens: null,
    branch: null,
    added: 0,
    removed: 0,
    ahead: null,
    behind: null,
    usage: null,
    catalog: null,
    ...overrides,
  }
}

function stubChat(
  overrides: Partial<ChatData> = {},
  post: () => Response = () => jsonResponse({ ok: true }),
): FetchMock {
  return stubFetch((_url, init) =>
    init?.method === 'POST' ? post() : jsonResponse(chatData(overrides)),
  )
}

function posts(fetchMock: FetchMock): { url: string; body: unknown }[] {
  return fetchMock.mock.calls
    .filter(([, init]) => init?.method === 'POST')
    .map(([url, init]) => ({
      url,
      body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    }))
}

it('folds four or more tool lines into an N steps row', async () => {
  stubChat({ messages: [tool(1), tool(2), tool(3), tool(4)] })
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  expect(await screen.findByText('4 steps')).toBeInTheDocument()
})

it('the Stop hooks still running after the reply are named under the chat', async () => {
  stubChat({ messages: [tool(1)], running: true, working: true, stopHooks: 3 })
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  expect(
    await screen.findByText('Running 3 end-of-turn hook(s): checks and backups'),
  ).toBeInTheDocument()
})

it('an update of Claude Code the session waits for is named under the chat', async () => {
  stubChat({ messages: [tool(1)], running: true, working: true, updatingTo: '2.1.355' })
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  expect(
    await screen.findByText('Updating Claude Code to 2.1.355, then going on'),
  ).toBeInTheDocument()
})

it('a background task left running after the turn is named', async () => {
  stubChat({
    messages: [tool(1)],
    running: true,
    background: ['Independent plan review: plan.md'],
  })
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  const line = await screen.findByRole('status', { name: 'Running in the background' })
  expect(line).toHaveTextContent('Independent plan review: plan.md')
  // A prompt still sends at once: no Stop, no queue.
  expect(screen.queryByRole('button', { name: 'Stop' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument()
})

it('the background line stops what the ended turn left running', async () => {
  const fetchMock = stubChat({ messages: [tool(1)], running: true, background: ['Plan review'] })
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  fireEvent.click(await screen.findByRole('button', { name: 'Stop the background tasks' }))
  await waitFor(() => {
    expect(posts(fetchMock).map((call) => call.url)).toContain(
      '/api/workspace/sessions/claude/background/stop',
    )
  })
})

it('the chat shows transcript rows and a permission card that allows', async () => {
  const fetchMock = stubChat({
    messages: [
      { ...tool(1), role: 'user', text: 'fix it', toolName: null, toolDetail: null },
      { ...tool(2), role: 'assistant', text: 'On it', toolName: null, toolDetail: null },
      tool(3),
    ],
    requests: [
      {
        id: 'r1',
        kind: 'permission',
        toolName: 'Bash',
        detail: 'npm test',
        questions: [],
        canAlwaysAllow: false,
      },
    ],
  })
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  expect(await screen.findByText('fix it')).toBeInTheDocument()
  expect(screen.getByText('On it')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '1 steps' }))
  expect(screen.getByText('f3.ts', { exact: false })).toBeInTheDocument()
  expect(screen.getByText('Claude wants to use Bash')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Allow' }))
  await waitFor(() => {
    expect(posts(fetchMock)).toEqual([
      { url: '/api/workspace/sessions/claude/requests/r1', body: { kind: 'allow', always: false } },
    ])
  })
})

it('a failed answer to a request says why on its card', async () => {
  stubChat(
    {
      requests: [
        {
          id: 'r1',
          kind: 'permission',
          toolName: 'Bash',
          detail: 'npm test',
          questions: [],
          canAlwaysAllow: false,
        },
      ],
    },
    () => new Response('boom', { status: 500 }),
  )
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  fireEvent.click(await screen.findByRole('button', { name: 'Allow' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'The Workmate server hit an error (500)',
  )
})

it('Enter sends the prompt, Shift+Enter adds a line', async () => {
  const fetchMock = stubChat()
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  const box = await screen.findByRole('textbox', { name: 'Message to Claude' })
  fireEvent.change(box, { target: { value: 'hello' } })
  fireEvent.keyDown(box, { key: 'Enter', shiftKey: true })
  expect(posts(fetchMock)).toEqual([])
  fireEvent.keyDown(box, { key: 'Enter' })
  await waitFor(() => {
    expect(posts(fetchMock)).toEqual([
      { url: '/api/workspace/sessions/claude/prompt', body: { text: 'hello', images: [] } },
    ])
  })
  expect(box).toHaveValue('')
})

it('Stop shows while working and calls interrupt', async () => {
  const fetchMock = stubChat({ working: true })
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  await screen.findByRole('button', { name: 'Stop' })
  // One button: Stop while there is nothing to send, Send once something is typed.
  expect(screen.queryByRole('button', { name: 'Send' })).toBeNull()
  const box = screen.getByRole('textbox', { name: 'Message to Claude' })
  fireEvent.change(box, { target: { value: 'wait' } })
  expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull()
  fireEvent.change(box, { target: { value: '' } })
  fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
  await waitFor(() => {
    expect(posts(fetchMock).map((post) => post.url)).toEqual([
      '/api/workspace/sessions/claude/interrupt',
    ])
  })
})

it('shows no permission mode picker', async () => {
  stubChat({ model: 'claude-opus' })
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  expect(await screen.findByRole('button', { name: 'Session settings' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Permission mode/ })).not.toBeInTheDocument()
})

it('a 409 on send shows the start error text', async () => {
  stubChat({}, () => jsonResponse({ ok: false, error: { code: 'worktreeMissing' } }, 409))
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  const box = await screen.findByRole('textbox', { name: 'Message to Claude' })
  fireEvent.change(box, { target: { value: 'hello' } })
  fireEvent.keyDown(box, { key: 'Enter' })
  expect(await screen.findByText('The ticket has no worktree yet')).toBeInTheDocument()
})

it('says so when there is no conversation yet', async () => {
  stubChat({})
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  expect(await screen.findByText(/No conversation yet/)).toBeInTheDocument()
})

it('says Claude is starting while a session with no messages runs', async () => {
  stubChat({ running: true })
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  expect(await screen.findByText('Claude is starting...')).toBeInTheDocument()
})

it('marks history shown before Claude has started as an earlier session', async () => {
  stubChat({ messages: [tool(1)] })
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  expect(await screen.findByText(/history of an earlier session/)).toBeInTheDocument()
})

it('shows no earlier-session note while Claude runs', async () => {
  stubChat({ messages: [tool(1)], running: true })
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  expect(await screen.findByText('f1.ts')).toBeInTheDocument()
  expect(screen.queryByText(/history of an earlier session/)).not.toBeInTheDocument()
})

async function openSessionInfo(): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole('button', { name: 'Session settings' }))
  return screen.findByRole('dialog')
}

it('names the model under the message box; the settings hold it with the branch, changed lines and tokens', async () => {
  stubChat({
    model: 'claude-sonnet-5-5',
    branch: 'MDP-1',
    added: 947,
    removed: 117,
    contextTokens: 75500,
  })
  renderWithQuery(<ChatView session="MDP-1" tabId="MDP-1" />)
  expect(
    await screen.findByRole('button', { name: 'Model: claude-sonnet-5-5' }),
  ).toBeInTheDocument()
  const tip = await openSessionInfo()
  expect(tip).toHaveTextContent('claude-sonnet-5-5')
  expect(tip).toHaveTextContent('MDP-1')
  expect(tip).toHaveTextContent('+947')
  expect(tip).toHaveTextContent('-117')
  expect(tip).toHaveTextContent('75.5K')
})

it('shows the context percent and the plan usage in the popup', async () => {
  stubChat({
    model: 'claude-sonnet-5-5',
    contextTokens: 75500,
    usage: {
      contextPercent: 7.2,
      usage: { percent: 92, resetsAt: '2030-01-01T10:00:00Z' },
    },
  })
  renderWithQuery(<ChatView session="MDP-1" tabId="MDP-1" />)
  const tip = await openSessionInfo()
  const context = within(tip).getByRole('meter', { name: 'Context' })
  expect(context).toHaveAttribute('aria-valuenow', '7')
  expect(context).toHaveTextContent('75.5K')
  // Colored only when it needs a look: a low percent stays plain.
  expect(within(tip).getByText('7%')).not.toHaveClass('text-danger')
  expect(within(tip).getByText('92%')).toHaveClass('text-danger')
  expect(tip).toHaveTextContent(/resets /)
})

it('expands an Edit to its diff and shows a TodoWrite as a checklist', async () => {
  const base = tool(1)
  stubChat({
    messages: [
      {
        ...base,
        toolName: 'Edit',
        edit: { oldText: 'old line', newText: 'new line', added: 1, removed: 1 },
        output: 'done',
      },
      {
        ...tool(2),
        toolName: 'TodoWrite',
        todos: [
          { text: 'first', status: 'completed' },
          { text: 'second', status: 'in_progress' },
        ],
      },
    ],
  })
  renderWithQuery(<ChatView session="MDP-1" tabId="MDP-1" />)
  expect(await screen.findByText('second')).toBeInTheDocument()
  expect(screen.queryByText('new line')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /Edit/ }))
  expect(screen.getByText('new line')).toBeInTheDocument()
  expect(screen.getByText('old line')).toBeInTheDocument()
  expect(screen.getByText('done')).toBeInTheDocument()
})

it('a message typed while Claude works is sent as a queued prompt', async () => {
  const fetchMock = stubChat({ working: true })
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  const box = await screen.findByRole('textbox', { name: 'Message to Claude' })
  fireEvent.change(box, { target: { value: 'and also this' } })
  fireEvent.keyDown(box, { key: 'Enter' })
  await waitFor(() => {
    expect(posts(fetchMock).map((post) => post.url)).toEqual([
      '/api/workspace/sessions/claude/prompt',
    ])
  })
})

const EFFORTS = ['low', 'high', 'max'] as const
const CATALOG = {
  models: [
    {
      value: 'opus',
      label: 'Opus',
      description: 'For complex work',
      resolved: 'claude-opus-5-6',
      efforts: EFFORTS,
    },
    {
      value: 'sonnet',
      label: 'Sonnet',
      description: 'For simpler tasks',
      resolved: 'claude-sonnet-5-6',
      efforts: EFFORTS,
    },
  ],
  commands: [
    { name: 'ship', description: 'Run the ticket flow', hint: '<key>', builtin: false },
    { name: 'postman:flows', description: 'Run a flow', hint: '', builtin: false },
    { name: 'recap', description: 'One line on the chat', hint: '', builtin: true },
    { name: 'compact', description: 'Summarize the conversation', hint: '', builtin: true },
  ],
}

it('switches the model in the session settings', async () => {
  const fetchMock = stubChat({ model: 'claude-opus-5-6', catalog: CATALOG })
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  const settings = await openSessionInfo()
  expect(within(settings).getByRole('radio', { name: 'Opus' })).toBeChecked()
  fireEvent.click(within(settings).getByRole('radio', { name: 'Sonnet' }))
  await waitFor(() => {
    expect(posts(fetchMock)).toEqual([
      { url: '/api/workspace/sessions/claude/model', body: { model: 'sonnet' } },
    ])
  })
})

it('picks an effort among the levels the model takes, also while Claude works', async () => {
  const fetchMock = stubChat({
    model: 'claude-opus-5-6',
    catalog: CATALOG,
    effort: 'low',
    working: true,
  })
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  const settings = await openSessionInfo()
  expect(within(settings).getByRole('radio', { name: 'Sonnet' })).toBeDisabled()
  expect(within(settings).getByRole('radio', { name: 'Low' })).toBeChecked()
  expect(within(settings).queryByRole('radio', { name: 'Medium' })).not.toBeInTheDocument()
  fireEvent.click(within(settings).getByRole('radio', { name: 'Max' }))
  await waitFor(() => {
    expect(posts(fetchMock)).toEqual([
      { url: '/api/workspace/sessions/claude/effort', body: { effort: 'max' } },
    ])
  })
})

it('a command button puts the command before what was typed, and sends nothing', async () => {
  const fetchMock = stubChat({ catalog: CATALOG })
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  const box = await screen.findByRole('textbox', { name: 'Message to Claude' })
  fireEvent.change(box, { target: { value: 'MDP-1' } })
  const settings = await openSessionInfo()
  expect(within(settings).queryByRole('button', { name: 'ship' })).not.toBeInTheDocument()
  fireEvent.click(within(settings).getByRole('button', { name: 'Commands' }))
  expect(within(settings).getByRole('button', { name: 'recap' })).toBeInTheDocument()
  // Compact has its own button above; it is not repeated among the commands.
  expect(within(settings).queryByRole('button', { name: 'compact' })).not.toBeInTheDocument()
  fireEvent.change(within(settings).getByRole('textbox', { name: 'Find a command' }), {
    target: { value: 'ticket' },
  })
  expect(within(settings).queryByRole('button', { name: 'recap' })).not.toBeInTheDocument()
  fireEvent.click(within(settings).getByRole('button', { name: 'ship' }))
  expect(box).toHaveValue('/ship MDP-1')
  expect(posts(fetchMock)).toEqual([])
})

it('opens an earlier chat from the session settings', async () => {
  const chat = {
    id: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
    title: 'Fix the board',
    modifiedAt: '2026-11-25T03:00:00Z',
    current: false,
  }
  const fetchMock = stubFetch((url, init) =>
    init?.method === 'POST'
      ? jsonResponse({ ok: true })
      : jsonResponse(url.endsWith('/past-chats') ? [chat] : chatData()),
  )
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  const settings = await openSessionInfo()
  fireEvent.click(within(settings).getByRole('button', { name: 'Open an earlier chat' }))
  fireEvent.click(await within(settings).findByRole('button', { name: /Fix the board/ }))
  await waitFor(() => {
    expect(posts(fetchMock)).toEqual([
      { url: '/api/workspace/sessions/claude/resume', body: { sessionId: chat.id } },
    ])
  })
})

it('the session settings open with what an older server sends', async () => {
  const older: Record<string, unknown> = {
    ...chatData({ model: 'claude-opus-5-6' }),
    catalog: {
      models: [{ value: 'opus', label: 'Opus' }],
      commands: [{ name: 'ship', description: 'Run', hint: '' }],
    },
  }
  delete older['effort']
  stubFetch(() => jsonResponse(older))
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  const settings = await openSessionInfo()
  expect(within(settings).getByRole('radio', { name: 'Opus' })).toBeChecked()
  expect(within(settings).queryByRole('radiogroup', { name: 'Effort' })).not.toBeInTheDocument()
  fireEvent.click(within(settings).getByRole('button', { name: 'Commands' }))
  expect(within(settings).getByRole('button', { name: 'ship' })).toBeInTheDocument()
})

it('suggests slash commands and completes one with Tab', async () => {
  stubChat({ catalog: CATALOG })
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  const box = await screen.findByRole('textbox', { name: 'Message to Claude' })
  await screen.findByRole('textbox', { name: 'Message to Claude' })
  await waitFor(() => {
    fireEvent.change(box, { target: { value: '/sh', selectionStart: 3 } })
    expect(screen.getByRole('option', { name: /\/ship <key>/ })).toBeInTheDocument()
  })
  expect(screen.queryByRole('option', { name: /compact/ })).not.toBeInTheDocument()
  fireEvent.keyDown(box, { key: 'Tab' })
  expect(box).toHaveValue('/ship ')
})

it('/resume lists the folder chats and picking one resumes it', async () => {
  const chats = [
    {
      id: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
      title: 'Fix the board',
      modifiedAt: '2026-11-25T03:00:00Z',
      current: false,
    },
    {
      id: '0f8fad5b-d9cb-469f-a165-70867728950e',
      title: null,
      modifiedAt: '2026-11-24T03:00:00Z',
      current: true,
    },
  ]
  const fetchMock = stubFetch((url, init) => {
    if (init?.method === 'POST') {
      return jsonResponse({ ok: true })
    }
    return jsonResponse(url.endsWith('/past-chats') ? chats : chatData({ catalog: CATALOG }))
  })
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  const box = await screen.findByRole('textbox', { name: 'Message to Claude' })
  await waitFor(() => {
    fireEvent.change(box, { target: { value: '/res', selectionStart: 4 } })
    expect(screen.getByRole('option', { name: /\/resume/ })).toBeInTheDocument()
  })
  fireEvent.keyDown(box, { key: 'Tab' })
  expect(box).toHaveValue('/resume ')
  fireEvent.change(box, { target: { value: '/resume ', selectionStart: 8 } })
  expect(await screen.findByRole('option', { name: /Fix the board/ })).toBeInTheDocument()
  expect(screen.getByRole('option', { name: /\(no prompt\).*shown now/ })).toBeInTheDocument()
  fireEvent.keyDown(box, { key: 'Enter' })
  await waitFor(() => {
    expect(posts(fetchMock)).toEqual([
      {
        url: '/api/workspace/sessions/claude/resume',
        body: { sessionId: '7c9e6679-7425-40de-944b-e07fc1f90ae7' },
      },
    ])
  })
  expect(box).toHaveValue('')
})

it('pastes an image, shows it, and sends it with the prompt', async () => {
  const fetchMock = stubChat()
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  const box = await screen.findByRole('textbox', { name: 'Message to Claude' })
  const file = new File(['png-bytes'], 'shot.png', { type: 'image/png' })
  fireEvent.paste(box, { clipboardData: { files: [file] } })
  expect(await screen.findByRole('img', { name: 'Pasted image' })).toBeInTheDocument()
  fireEvent.keyDown(box, { key: 'Enter' })
  await waitFor(() => {
    expect(posts(fetchMock)).toHaveLength(1)
  })
  const post = posts(fetchMock)[0]
  expect(post?.url).toBe('/api/workspace/sessions/claude/prompt')
  expect(post?.body).toMatchObject({ images: [{ mediaType: 'image/png' }] })
})

it('previews a rewind, asks first, and only then puts the files back', async () => {
  const fetchMock = stubFetch((url, init) => {
    if (init?.method === 'POST') {
      return jsonResponse({ canRewind: true, error: null, files: 3, insertions: 10, deletions: 2 })
    }
    return jsonResponse(
      chatData({
        running: true,
        messages: [
          {
            ...tool(1),
            role: 'user',
            text: 'fix it',
            toolName: null,
            toolDetail: null,
            uuid: 'u-1',
          },
        ],
      }),
    )
  })
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  fireEvent.click(await screen.findByRole('button', { name: 'Go back to here' }))
  expect(await screen.findByText(/Put 3 file\(s\) back/)).toBeInTheDocument()
  expect(posts(fetchMock).map((post) => post.body)).toEqual([{ messageId: 'u-1', dryRun: true }])
  fireEvent.click(screen.getByRole('button', { name: 'Files only' }))
  await waitFor(() => {
    expect(posts(fetchMock).map((post) => post.body)).toEqual([
      { messageId: 'u-1', dryRun: true },
      { messageId: 'u-1', dryRun: false },
    ])
  })
  await waitFor(() => {
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })
})

it('offers no rewind while Claude is not running', async () => {
  stubChat({
    messages: [
      { ...tool(1), role: 'user', text: 'fix it', toolName: null, toolDetail: null, uuid: 'u-1' },
    ],
  })
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  expect(await screen.findByText('fix it')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Go back to here' })).not.toBeInTheDocument()
})

function userMessage(id: number, text: string): ChatMessage {
  // Its own transcript line: rows of one line are one prompt.
  return { ...tool(id), id: id * 100, role: 'user', text, toolName: null, toolDetail: null }
}

it('Up in the empty box recalls earlier prompts, Down comes back to the draft', async () => {
  stubChat({ messages: [userMessage(1, 'first'), userMessage(2, 'second')] })
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  const box = await screen.findByRole<HTMLTextAreaElement>('textbox', {
    name: 'Message to Claude',
  })
  await screen.findByText('second')
  fireEvent.change(box, { target: { value: 'draft' } })
  box.setSelectionRange(0, 0)
  fireEvent.keyDown(box, { key: 'ArrowUp' })
  expect(box).toHaveValue('second')
  box.setSelectionRange(0, 0)
  fireEvent.keyDown(box, { key: 'ArrowUp' })
  expect(box).toHaveValue('first')
  fireEvent.keyDown(box, { key: 'ArrowDown' })
  expect(box).toHaveValue('second')
  fireEvent.keyDown(box, { key: 'ArrowDown' })
  expect(box).toHaveValue('draft')
})

it('shows a sent prompt at once, before the transcript has it', async () => {
  stubChat()
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  const box = await screen.findByRole('textbox', { name: 'Message to Claude' })
  fireEvent.change(box, { target: { value: 'hello there' } })
  fireEvent.keyDown(box, { key: 'Enter' })
  expect(await screen.findByText('hello there')).toBeInTheDocument()
})

it('the clear button empties the box', async () => {
  stubChat({ working: true })
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  const box = await screen.findByRole('textbox', { name: 'Message to Claude' })
  expect(screen.queryByRole('button', { name: 'Clear text' })).not.toBeInTheDocument()
  fireEvent.change(box, { target: { value: 'draft' } })
  fireEvent.click(screen.getByRole('button', { name: 'Clear text' }))
  expect(box).toHaveValue('')
})

it('a jump-to-latest button shows once the reader scrolls up and takes them to the bottom', async () => {
  stubChat({ messages: [tool(1)] })
  renderWithQuery(<ChatView session="MDP-1" tabId="MDP-1" />)
  await screen.findByText(/f1\.ts/)
  expect(screen.queryByRole('button', { name: 'Go to the latest message' })).toBeNull()
  const list = screen.getByTestId('chat-list')
  Object.defineProperty(list, 'scrollHeight', { value: 1000, configurable: true })
  Object.defineProperty(list, 'clientHeight', { value: 300, configurable: true })
  list.scrollTop = 100
  fireEvent.scroll(list)
  fireEvent.click(await screen.findByRole('button', { name: 'Go to the latest message' }))
  expect(list.scrollTop).toBe(1000)
})

it('a file path in a reply opens the file in the Files view; a web link stays a web link', async () => {
  const groups = [
    { id: 'wt0', label: 'BE - Backend', root: 'C:/wt/claude', paths: ['src/app.ts'], error: null },
  ]
  stubFetch((url) =>
    url === '/api/workspace/tabs/claude/files'
      ? jsonResponse(groups)
      : jsonResponse(
          chatData({
            messages: [
              {
                ...tool(1),
                role: 'assistant',
                text: 'Fixed in `src/app.ts:12`, see [the docs](https://example.com/doc.md).',
                toolName: null,
                toolDetail: null,
              },
            ],
          }),
        ),
  )
  const opened: unknown[] = []
  const listener = (event: Event): void => {
    opened.push((event as CustomEvent).detail)
  }
  window.addEventListener(OPEN_FILE_EVENT, listener)
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  fireEvent.click(await screen.findByRole('button', { name: 'src/app.ts:12' }))
  expect(opened).toEqual([
    expect.objectContaining({ tabId: 'claude', group: 'wt0', path: 'src/app.ts', line: 12 }),
  ])
  expect(screen.getByRole('link', { name: 'the docs' })).toHaveAttribute(
    'href',
    'https://example.com/doc.md',
  )
  window.removeEventListener(OPEN_FILE_EVENT, listener)
})

it('selecting text in a reply offers Quote, which puts it in the prompt box to answer under', async () => {
  stubChat({
    messages: [
      {
        ...tool(1),
        role: 'assistant',
        text: 'Option one is faster. Option two is safer.',
        toolName: null,
        toolDetail: null,
      },
    ],
  })
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  const reply = await screen.findByText('Option one is faster. Option two is safer.')
  const text = reply.firstChild
  if (text === null) {
    throw new Error('no text node')
  }
  const range = document.createRange()
  range.setStart(text, 22)
  range.setEnd(text, 42)
  window.getSelection()?.removeAllRanges()
  window.getSelection()?.addRange(range)
  act(() => {
    document.dispatchEvent(new Event('selectionchange'))
  })
  fireEvent.click(await screen.findByRole('button', { name: 'Quote' }))
  expect(screen.getByRole('textbox')).toHaveValue('> Option two is safer.\n\n')
  expect(screen.queryByRole('button', { name: 'Quote' })).not.toBeInTheDocument()
})

async function noteOn(text: string, comment: string): Promise<void> {
  const node = (await screen.findByText(text)).firstChild
  if (node === null) {
    throw new Error('no text node')
  }
  const range = document.createRange()
  range.selectNodeContents(node)
  window.getSelection()?.removeAllRanges()
  window.getSelection()?.addRange(range)
  act(() => {
    document.dispatchEvent(new Event('selectionchange'))
  })
  fireEvent.click(await screen.findByRole('button', { name: 'Note' }))
  const box = within(screen.getByRole('dialog', { name: 'Note' })).getByRole('textbox')
  fireEvent.change(box, { target: { value: comment } })
  fireEvent.keyDown(box, { key: 'Enter' })
}

const TWO_POINTS = [
  { ...userMessage(2, 'x'), role: 'assistant' as const, text: 'First point.\n\nSecond point.' },
]

it('gathers notes on passages and sends them all with one message', async () => {
  const fetchMock = stubChat({ messages: TWO_POINTS })
  renderWithQuery(<ChatView session="notes-1" tabId="claude" />)
  await noteOn('First point.', 'skip')
  await noteOn('Second point.', 'do it')
  const list = screen.getByRole('region', { name: 'Notes' })
  expect(within(list).getByText(/^2 note/)).toBeInTheDocument()

  fireEvent.change(within(list).getByDisplayValue('skip'), { target: { value: 'skip this' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await waitFor(() => {
    expect(posts(fetchMock).map((post) => post.body)).toEqual([
      expect.objectContaining({
        text: '> First point.\n\nskip this\n\n> Second point.\n\ndo it',
      }),
    ])
  })
  expect(screen.queryByRole('region', { name: 'Notes' })).not.toBeInTheDocument()
})

it('puts the notes back when the message could not be sent', async () => {
  stubChat({ messages: TWO_POINTS }, () => jsonResponse({ error: 'x' }, 500))
  renderWithQuery(<ChatView session="notes-2" tabId="claude" />)
  await noteOn('First point.', 'skip')
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  expect(await screen.findByRole('alert')).toBeInTheDocument()
  expect(screen.getByDisplayValue('skip')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Remove the note' }))
  expect(screen.queryByRole('region', { name: 'Notes' })).not.toBeInTheDocument()
})

it('the right-click menu on a message quotes it and rewinds from it', async () => {
  const fetchMock = stubFetch((url, init) => {
    if (init?.method === 'POST') {
      return jsonResponse({ canRewind: true, error: null, files: 1, insertions: 1, deletions: 0 })
    }
    return jsonResponse(
      chatData({
        running: true,
        messages: [{ ...userMessage(1, 'fix it'), uuid: 'u-1' }],
      }),
    )
  })
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  const target = menuTargetOf(await screen.findByText('fix it'))
  expect(menuItemsFor(target)[0]).toEqual(['copyMessage', 'quoteMessage', 'rewindHere'])

  await act(() => runMenuItem('quoteMessage', target, new QueryClient()))
  expect(screen.getByRole('textbox')).toHaveValue('> fix it\n\n')
  await act(() => runMenuItem('rewindHere', target, new QueryClient()))
  await waitFor(() => {
    expect(posts(fetchMock).map((post) => post.body)).toEqual([{ messageId: 'u-1', dryRun: true }])
  })
})

it('Compact in the session popup asks what to keep and sends it along', async () => {
  const fetchMock = stubChat({ model: 'claude-sonnet-5-5' })
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  const info = await openSessionInfo()
  fireEvent.click(within(info).getByRole('button', { name: 'Compact' }))
  const ask = await screen.findByRole('dialog', { name: 'Compact' })
  fireEvent.change(within(ask).getByRole('textbox'), { target: { value: 'the API\ndecisions' } })
  fireEvent.click(within(ask).getByRole('button', { name: 'Compact' }))
  await waitFor(() => {
    expect(posts(fetchMock)).toEqual([
      {
        url: '/api/workspace/sessions/claude/prompt',
        body: { text: '/compact the API decisions', images: [] },
      },
    ])
  })
})

it('a very long chat offers to compact', async () => {
  stubChat({ contextTokens: 312_400 })
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  fireEvent.click(await screen.findByRole('button', { name: 'Long chat 312K · Compact' }))
  const ask = await screen.findByRole('dialog', { name: 'Compact' })
  expect(ask).toBeInTheDocument()
})

it('Edit and ask again puts the files back, drops the chat, and the prompt returns to the box', async () => {
  const fetchMock = stubFetch((url, init) =>
    init?.method !== 'POST'
      ? jsonResponse(
          chatData({ running: true, messages: [{ ...userMessage(1, 'fix it'), uuid: 'u-1' }] }),
        )
      : url.endsWith('/rewind')
        ? jsonResponse({ canRewind: true, error: null, files: 1, insertions: 1, deletions: 0 })
        : jsonResponse({ ok: true }),
  )
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  fireEvent.click(await screen.findByRole('button', { name: 'Go back to here' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Edit and ask again' }))
  await waitFor(() => {
    expect(screen.getByRole('textbox')).toHaveValue('fix it')
  })
  expect(posts(fetchMock).map((post) => [post.url.split('/').at(-1), post.body])).toEqual([
    ['rewind', { messageId: 'u-1', dryRun: true }],
    ['rewind', { messageId: 'u-1', dryRun: false }],
    ['ask-again', { messageId: 'u-1' }],
  ])
})

it('with no files to put back only the chat goes back, and a refusal says why', async () => {
  const fetchMock = stubFetch((url, init) =>
    init?.method !== 'POST'
      ? jsonResponse(
          chatData({ running: true, messages: [{ ...userMessage(1, 'fix it'), uuid: 'u-1' }] }),
        )
      : url.endsWith('/rewind')
        ? jsonResponse({ canRewind: true, error: null, files: 0, insertions: 0, deletions: 0 })
        : jsonResponse({ ok: false, error: { code: 'cannotAskAgain' } }, 409),
  )
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  fireEvent.click(await screen.findByRole('button', { name: 'Go back to here' }))
  expect(await screen.findByText('No files changed since this message.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Files only' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Edit and ask again' }))
  expect(await screen.findByText(/cannot go back to that prompt/)).toBeInTheDocument()
  expect(posts(fetchMock).map((post) => post.url.split('/').at(-1))).toEqual([
    'rewind',
    'ask-again',
  ])
  expect(screen.getByRole('textbox')).toHaveValue('')
})

it('Clear asks first, and only a confirm sends /clear', async () => {
  const fetchMock = stubChat({ model: 'claude-sonnet-5-5' })
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  fireEvent.click(within(await openSessionInfo()).getByRole('button', { name: 'Clear...' }))
  const ask = await screen.findByRole('dialog', { name: 'Clear' })
  expect(ask).toHaveTextContent('Open an earlier chat')
  fireEvent.click(within(ask).getByRole('button', { name: 'Cancel' }))
  await waitFor(() => {
    expect(screen.queryByRole('dialog', { name: 'Clear' })).toBeNull()
  })
  expect(posts(fetchMock)).toEqual([])
  fireEvent.click(within(await openSessionInfo()).getByRole('button', { name: 'Clear...' }))
  fireEvent.click(
    within(await screen.findByRole('dialog', { name: 'Clear' })).getByRole('button', {
      name: 'Clear',
    }),
  )
  await waitFor(() => {
    expect(posts(fetchMock)).toEqual([
      { url: '/api/workspace/sessions/claude/prompt', body: { text: '/clear', images: [] } },
    ])
  })
})

it('Compact and Clear wait while Claude works', async () => {
  stubChat({ model: 'claude-sonnet-5-5', working: true })
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  const info = await openSessionInfo()
  expect(within(info).getByRole('button', { name: 'Compact' })).toBeDisabled()
  expect(within(info).getByRole('button', { name: 'Clear...' })).toBeDisabled()
})

it('a failed Compact says why', async () => {
  stubChat({ model: 'claude-sonnet-5-5' }, () =>
    jsonResponse({ ok: false, error: { code: 'worktreeMissing' } }, 409),
  )
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  fireEvent.click(within(await openSessionInfo()).getByRole('button', { name: 'Compact' }))
  fireEvent.click(
    within(await screen.findByRole('dialog', { name: 'Compact' })).getByRole('button', {
      name: 'Compact',
    }),
  )
  expect(await screen.findByText('The ticket has no worktree yet')).toBeInTheDocument()
})

const WAITING = [
  { id: 'w1', text: 'then the tests', images: 0, held: false },
  { id: 'w2', text: 'and the docs', images: 1, held: true },
]

it('a waiting message can be sent now, held, or taken back into the box with its image', async () => {
  const image = { mediaType: 'image/png', data: 'AAA' }
  const fetchMock = stubChat({ working: true, waiting: WAITING }, () =>
    jsonResponse({ ok: true, text: 'and the docs', images: [image] }),
  )
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  const list = await screen.findByRole('list', { name: 'Waiting messages' })
  const [first, second] = within(list).getAllByRole('listitem')
  if (first === undefined || second === undefined) {
    throw new Error('two rows expected')
  }
  // One that is held already has no button to hold it.
  expect(within(second).queryByRole('button', { name: 'Send when this turn ends' })).toBeNull()
  const urls = (): string[] => posts(fetchMock).map((post) => post.url.split('/waiting/')[1] ?? '')
  const press = async (row: HTMLElement, name: string | RegExp): Promise<void> => {
    const button = within(row).getByRole('button', { name })
    await waitFor(() => {
      expect(button).toBeEnabled()
    })
    fireEvent.click(button)
  }
  await press(first, 'Send when this turn ends')
  await press(first, /^Send now/)
  await press(second, 'Edit')
  expect(await screen.findByRole('img', { name: 'Pasted image' })).toBeInTheDocument()
  expect(screen.getByRole('textbox', { name: 'Message to Claude' })).toHaveValue('and the docs')
  expect(urls()).toEqual(['w1/hold', 'w1/now', 'w2/take'])
})

it('a message Claude has read already says so', async () => {
  stubChat({ working: true, waiting: WAITING }, () =>
    jsonResponse({ ok: false, error: { code: 'promptTaken' } }, 409),
  )
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  const [remove] = await screen.findAllByRole('button', { name: 'Remove' })
  if (remove !== undefined) {
    fireEvent.click(remove)
  }
  expect(await screen.findByText('Claude has already read this message.')).toBeInTheDocument()
})

it('while Claude works a message can be sent for the end of the turn', async () => {
  const fetchMock = stubChat({ working: true })
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  const box = await screen.findByRole('textbox', { name: 'Message to Claude' })
  fireEvent.change(box, { target: { value: 'later' } })
  fireEvent.click(await screen.findByRole('button', { name: 'Send when this turn ends' }))
  await waitFor(() => {
    expect(posts(fetchMock).map((post) => post.body)).toEqual([
      { text: 'later', images: [], later: true },
    ])
  })
  expect(box).toHaveValue('')
  expect(screen.queryByText('later')).not.toBeInTheDocument()
})

it('on a touch screen Enter adds a line, and only the button sends', async () => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('coarse'),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }))
  const fetchMock = stubChat()
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  const box = await screen.findByRole('textbox', { name: 'Message to Claude' })
  fireEvent.change(box, { target: { value: 'hello' } })
  expect(fireEvent.keyDown(box, { key: 'Enter' })).toBe(true) // the browser adds the line
  expect(posts(fetchMock)).toEqual([])
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await waitFor(() => {
    expect(posts(fetchMock)).toHaveLength(1)
  })
})

it('scrolled up, a waiting request is announced, and sending goes back to the newest', async () => {
  stubChat({
    messages: [tool(1)],
    requests: [
      {
        id: 'r1',
        kind: 'permission',
        toolName: 'Bash',
        detail: 'npm test',
        questions: [],
        canAlwaysAllow: false,
      },
    ],
  })
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  await screen.findByRole('button', { name: 'Allow' })
  const list = screen.getByTestId('chat-list')
  Object.defineProperty(list, 'scrollHeight', { value: 1000, configurable: true })
  Object.defineProperty(list, 'clientHeight', { value: 300, configurable: true })
  const scrollUp = (): void => {
    list.scrollTop = 100
    fireEvent.scroll(list)
  }
  scrollUp()
  fireEvent.click(await screen.findByRole('button', { name: 'Claude is waiting for you' }))
  expect(list.scrollTop).toBe(1000)

  scrollUp()
  const box = screen.getByRole('textbox', { name: 'Message to Claude' })
  fireEvent.change(box, { target: { value: 'hello' } })
  fireEvent.keyDown(box, { key: 'Enter' })
  expect(list.scrollTop).toBe(1000)
  expect(screen.queryByRole('button', { name: 'Claude is waiting for you' })).toBeNull()
})

it('/btw in the message box asks beside the chat instead of sending a prompt', async () => {
  const fetchMock = stubFetch((url, init) =>
    init?.method === 'POST' && url.endsWith('/aside')
      ? jsonResponse({ ok: true, answer: 'Forty-two.' })
      : jsonResponse(chatData({ running: true, working: true })),
  )
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  const box = await screen.findByRole('textbox', { name: 'Message to Claude' })
  fireEvent.change(box, { target: { value: '/btw how many?' } })
  fireEvent.keyDown(box, { key: 'Enter' })
  expect(await screen.findByText('Forty-two.')).toBeInTheDocument()
  expect(box).toHaveValue('')
  expect(posts(fetchMock).map(({ url }) => url.split('/').at(-1))).toEqual(['aside'])
})

it('shows the messages before the view on request, until there are none', async () => {
  const view = chatData({ messages: [tool(900)], hasMore: true })
  const fetchMock = stubFetch((url) =>
    jsonResponse(
      url.includes('/chat/earlier')
        ? {
            transcript: view.transcript,
            messages: [{ ...tool(100), role: 'user', text: 'the very first prompt' }],
            hasMore: false,
          }
        : view,
    ),
  )
  renderWithQuery(<ChatView session="claude" tabId="claude" />)
  fireEvent.click(await screen.findByRole('button', { name: 'Show earlier messages' }))
  expect(await screen.findByText('the very first prompt')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Show earlier messages' })).toBeNull()
  expect(fetchMock.mock.calls.some(([url]) => url.endsWith('/chat/earlier?before=900'))).toBe(true)
})

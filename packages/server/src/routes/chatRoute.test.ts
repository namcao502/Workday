import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { claudeProjectDirName, type ChatView, type PastChat } from '@workmate/core'
import type { FastifyInstance, LightMyRequestResponse } from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { buildTestApp, LOOPBACK_HEADERS, type TestApp } from '../testing/testApp.js'

const SESSION_ID = '0f8fad5b-d9cb-469f-a165-70867728950e'
const PROMPT_LINE = `${JSON.stringify({ type: 'user', message: { content: 'hi' } })}\n`
const openApps: FastifyInstance[] = []

afterEach(async () => {
  await Promise.all(openApps.splice(0).map((app) => app.close()))
})

interface Setup {
  readonly testApp: TestApp
  readonly devRepoPath: string
}

// The main dev-repo terminal "claude"; its agent starts with the first prompt.
async function setup(): Promise<Setup> {
  const testApp = await buildTestApp()
  openApps.push(testApp.app)
  const devRepoPath = mkdtempSync(join(tmpdir(), 'workmate-repo-'))
  await testApp.app.inject({
    method: 'PUT',
    url: '/api/settings',
    headers: LOOPBACK_HEADERS,
    payload: { workspace: { devRepoPath } },
  })
  await testApp.services.workspace.addTerminal(null)
  return { testApp, devRepoPath }
}

function post(
  testApp: TestApp,
  path: string,
  payload: unknown,
  session = 'claude',
): Promise<LightMyRequestResponse> {
  return testApp.app.inject({
    method: 'POST',
    url: `/api/workspace/sessions/${session}/${path}`,
    headers: LOOPBACK_HEADERS,
    payload: payload as object,
  })
}

describe('chat routes', () => {
  it('git-fetch fetches the session folder, 404 for an unknown session', async () => {
    const { testApp } = await setup()
    // The temp dev repo is no git repo, so the fetch fails but still answers.
    expect((await post(testApp, 'git-fetch', {})).json()).toEqual({ ok: false })
    expect((await post(testApp, 'git-fetch', {}, 'ghost')).statusCode).toBe(404)
  })

  it('sets a known effort and shows it in the chat; anything else is refused', async () => {
    const { testApp } = await setup()
    expect((await post(testApp, 'effort', { effort: 'silly' })).statusCode).toBe(400)
    expect((await post(testApp, 'effort', { effort: 'high' }, 'ghost')).statusCode).toBe(404)
    expect((await post(testApp, 'effort', { effort: 'high' })).json()).toEqual({ ok: true })
    expect(testApp.services.workspace.chat('claude')?.effort).toBe('high')
  })

  it('answers a question beside the chat without a prompt, with the earlier ones along', async () => {
    const { testApp } = await setup()
    const history = [{ question: 'a?', response: 'b' }]
    expect((await post(testApp, 'aside', { question: ' ', history })).statusCode).toBe(400)
    expect((await post(testApp, 'aside', { question: 'why?', history: [{}] })).statusCode).toBe(400)
    expect(
      (await post(testApp, 'aside', { question: 'why?', history: [] }, 'ghost')).statusCode,
    ).toBe(404)
    const reply = await post(testApp, 'aside', { question: 'why?', history })
    expect(reply.json()).toEqual({ ok: true, answer: 'Because.' })
    const agent = testApp.agent.last()
    expect(agent.asides).toEqual([{ question: 'why?', history }])
    expect(agent.sent).toEqual([])
    agent.asideAnswer = null
    const failed = await post(testApp, 'aside', { question: 'why?', history: [] })
    expect(failed.statusCode).toBe(409)
    expect(failed.json()).toEqual({ ok: false, error: { code: 'asideFailed' } })
    expect(testApp.agent.handles).toHaveLength(1)
  })

  it('names a session, takes the name back with an empty one, and refuses a long one', async () => {
    const { testApp } = await setup()
    const shown = () => testApp.services.workspace.view().sessions.find((s) => s.name === 'claude')
    expect((await post(testApp, 'name', { name: 'x'.repeat(61) })).statusCode).toBe(400)
    expect((await post(testApp, 'name', {})).statusCode).toBe(400)
    expect((await post(testApp, 'name', { name: 'a' }, 'ghost')).statusCode).toBe(404)
    expect((await post(testApp, 'name', { name: ' Fix\n login ' })).json()).toEqual({ ok: true })
    expect(shown()).toMatchObject({ title: 'Fix login', named: true })
    await post(testApp, 'name', { name: ' ' })
    expect(shown()).toMatchObject({ title: null, named: false })
  })

  it('rejects an empty prompt with 400 and normalizes a sent one', async () => {
    const { testApp } = await setup()
    const empty = await post(testApp, 'prompt', { text: '  ' })
    expect(empty.statusCode).toBe(400)
    expect(testApp.agent.handles).toEqual([])
    const reply = await post(testApp, 'prompt', { text: 'café\r\nline 2' })
    expect(reply.json()).toEqual({ ok: true })
    expect(testApp.agent.last().sent).toEqual(['café\nline 2'])
  })

  it('sends an image alone and rejects a malformed or foreign image', async () => {
    const { testApp } = await setup()
    const image = { mediaType: 'image/png', data: 'iVBORw0KGgo=' }
    const bad = await post(testApp, 'prompt', {
      text: '',
      images: [{ ...image, mediaType: 'text/html' }],
    })
    expect(bad.statusCode).toBe(400)
    const notBase64 = await post(testApp, 'prompt', {
      text: 'x',
      images: [{ ...image, data: '<b>' }],
    })
    expect(notBase64.statusCode).toBe(400)
    expect(testApp.agent.handles).toEqual([])
    const reply = await post(testApp, 'prompt', { text: '', images: [image] })
    expect(reply.json()).toEqual({ ok: true })
    expect(testApp.agent.last().sentImages).toEqual([[image]])
  })

  it('rewinds files only for a live idle session and validates the body', async () => {
    const { testApp } = await setup()
    const messageId = '0f8fad5b-d9cb-469f-a165-70867728950e'
    const idle = await post(testApp, 'rewind', { messageId, dryRun: true })
    expect(idle.json()).toMatchObject({ canRewind: false, error: 'notRunning' })
    await post(testApp, 'prompt', { text: 'one' })
    const busy = await post(testApp, 'rewind', { messageId, dryRun: true })
    expect(busy.json()).toMatchObject({ canRewind: false, error: 'working' })
    testApp.agent.last().emit({ type: 'turnEnded', ok: true })
    const preview = await post(testApp, 'rewind', { messageId, dryRun: true })
    expect(preview.json()).toMatchObject({ canRewind: true, files: 2, insertions: 5 })
    expect(testApp.agent.last().rewinds).toEqual([{ messageId, dryRun: true }])
    const bad = await post(testApp, 'rewind', { messageId: 'not-a-uuid', dryRun: false })
    expect(bad.statusCode).toBe(400)
  })

  it('ask-again drops a prompt and what followed, and the next prompt resumes from before it', async () => {
    const { testApp, devRepoPath } = await setup()
    const second = '7c9e6679-7425-40de-944b-e07fc1f90ae7'
    const line = (type: string, uuid: string, parentUuid: string | null, content: string): string =>
      JSON.stringify({ type, uuid, parentUuid, message: { content } })
    const folder = join(testApp.homeDir, '.claude', 'projects', claudeProjectDirName(devRepoPath))
    mkdirSync(folder, { recursive: true })
    writeFileSync(
      join(folder, `${SESSION_ID}.jsonl`),
      [
        line('user', SESSION_ID, null, 'one'),
        line('assistant', 'a1', SESSION_ID, 'reply'),
        line('user', second, 'a1', 'two'),
        line('assistant', 'a2', second, 'wrong way'),
      ].join('\n') + '\n',
    )
    await post(testApp, 'resume', { sessionId: SESSION_ID })
    await post(testApp, 'prompt', { text: 'three' })
    const first = testApp.agent.last()
    first.emit({ type: 'init', sessionId: SESSION_ID, model: 'opus', mode: 'plan' })
    const busy = await post(testApp, 'ask-again', { messageId: second })
    expect(busy.json()).toEqual({ ok: false, error: { code: 'claudeWorking' } })
    first.emit({ type: 'turnEnded', ok: true })
    first.emit({ type: 'backgroundTasks', tasks: [{ id: 't', description: 'tests' }] })
    expect((await post(testApp, 'ask-again', { messageId: second })).statusCode).toBe(409)
    first.emit({ type: 'backgroundTasks', tasks: [] })

    const gone = await post(testApp, 'ask-again', {
      messageId: '11111111-1111-4111-8111-111111111111',
    })
    expect(gone.json()).toEqual({ ok: false, error: { code: 'cannotAskAgain' } })
    expect(first.closed).toBe(false)
    expect((await post(testApp, 'ask-again', { messageId: 'nope' })).statusCode).toBe(400)
    expect((await post(testApp, 'ask-again', { messageId: second })).json()).toEqual({ ok: true })
    expect(first.closed).toBe(true)
    const chat = await testApp.app.inject({
      url: '/api/workspace/sessions/claude/chat',
      headers: LOOPBACK_HEADERS,
    })
    const texts = chat.json<ChatView>().messages.map((message) => message.text)
    expect(texts).not.toContain('two')
    expect(texts).toContain('one')

    await post(testApp, 'prompt', { text: 'two, better' })
    expect(testApp.agent.last().options).toMatchObject({
      resume: SESSION_ID,
      resumeAt: 'a1',
      mode: 'plan',
    })
    // Once that turn is over, a restart resumes the whole chat, which now ends with the new prompt.
    testApp.agent.last().emit({ type: 'turnEnded', ok: true })
    testApp.agent.last().emit({ type: 'exited', error: null })
    await post(testApp, 'prompt', { text: 'next' })
    expect(testApp.agent.last().options).toMatchObject({ resume: SESSION_ID, resumeAt: null })
  })

  it('answers 404 for an unknown session', async () => {
    const { testApp } = await setup()
    const chat = await testApp.app.inject({
      url: '/api/workspace/sessions/ghost/chat',
      headers: LOOPBACK_HEADERS,
    })
    const replies = await Promise.all([
      post(testApp, 'prompt', { text: 'x' }, 'ghost'),
      post(testApp, 'interrupt', {}, 'ghost'),
      post(testApp, 'background/stop', {}, 'ghost'),
      post(testApp, 'mode', { mode: 'plan' }, 'ghost'),
      post(testApp, 'requests/call-1', { kind: 'approvePlan' }, 'ghost'),
    ])
    expect([chat, ...replies].map((reply) => reply.statusCode)).toEqual([
      404, 404, 404, 404, 404, 404,
    ])
  })

  it('a worktree-missing start answers the prompt route with 409 worktreeMissing', async () => {
    const { testApp } = await setup()
    await testApp.services.workspace.openTicketTab('MDP-9')
    const reply = await post(testApp, 'prompt', { text: 'x' }, 'MDP-9')
    expect(reply.statusCode).toBe(409)
    expect(reply.json()).toEqual({ ok: false, error: { code: 'worktreeMissing' } })
  })

  it('a prompt while a request is open answers 409 claudeWaiting', async () => {
    const { testApp } = await setup()
    await post(testApp, 'prompt', { text: 'one' })
    void testApp.agent.last().toolCall('Bash', { command: 'ls' })
    const reply = await post(testApp, 'prompt', { text: 'two' })
    expect(reply.statusCode).toBe(409)
    expect(reply.json()).toEqual({ ok: false, error: { code: 'claudeWaiting' } })
  })

  it('answering a request through the route resolves it; a wrong kind is 400, an unknown id 404', async () => {
    const { testApp } = await setup()
    await post(testApp, 'prompt', { text: 'one' })
    const call = testApp.agent.last().toolCall('Bash', { command: 'ls' })
    const malformed = await Promise.all([
      post(testApp, `requests/${call.call.id}`, { kind: 'allow' }),
      post(testApp, `requests/${call.call.id}`, { kind: 'answers', answers: { q: 1 } }),
      post(testApp, `requests/${call.call.id}`, { kind: 'nope' }),
    ])
    const wrongKind = await post(testApp, `requests/${call.call.id}`, { kind: 'approvePlan' })
    const unknown = await post(testApp, 'requests/call-99', { kind: 'deny', message: 'no' })
    const ok = await post(testApp, `requests/${call.call.id}`, { kind: 'allow', always: true })
    expect(malformed.map((reply) => reply.statusCode)).toEqual([400, 400, 400])
    expect(wrongKind.statusCode).toBe(400)
    expect(unknown.statusCode).toBe(404)
    expect(ok.json()).toEqual({ ok: true })
    expect(await call.decision).toEqual({ kind: 'allow', always: false })
  })

  it('interrupt and mode routes reach the session', async () => {
    const { testApp } = await setup()
    await post(testApp, 'prompt', { text: 'one' })
    const interrupt = await post(testApp, 'interrupt', {})
    const mode = await post(testApp, 'mode', { mode: 'acceptEdits' })
    const badMode = await post(testApp, 'mode', { mode: 'dontAsk' })
    expect(interrupt.json()).toEqual({ ok: true })
    expect(mode.json()).toEqual({ ok: true })
    expect(badMode.statusCode).toBe(400)
    expect(testApp.agent.last().interrupts).toBe(1)
    expect(testApp.agent.last().modes).toEqual(['acceptEdits'])
  })

  it('background/stop ends every background task of the session', async () => {
    const { testApp } = await setup()
    await post(testApp, 'prompt', { text: 'review it' })
    testApp.agent.last().emit({
      type: 'backgroundTasks',
      tasks: [
        { id: 't1', description: 'Plan review' },
        { id: 't2', description: 'npm test' },
      ],
    })
    const stop = await post(testApp, 'background/stop', {})
    expect(stop.json()).toEqual({ ok: true })
    expect(testApp.agent.last().stoppedTasks).toEqual(['t1', 't2'])
  })

  it('chat reads the transcript of the session id from init', async () => {
    const { testApp, devRepoPath } = await setup()
    const url = '/api/workspace/sessions/claude/chat'
    const empty = await testApp.app.inject({ url, headers: LOOPBACK_HEADERS })
    expect(empty.json<ChatView>()).toMatchObject({
      messages: [],
      running: false,
      mode: 'bypassPermissions',
    })

    const folder = join(testApp.homeDir, '.claude', 'projects', claudeProjectDirName(devRepoPath))
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, `${SESSION_ID}.jsonl`), PROMPT_LINE)
    await post(testApp, 'prompt', { text: 'hi' })
    testApp.agent
      .last()
      .emit({ type: 'init', sessionId: SESSION_ID, model: 'opus', mode: 'default' })
    const chat = (await testApp.app.inject({ url, headers: LOOPBACK_HEADERS })).json<ChatView>()
    expect(chat.messages.map((message) => message.text)).toEqual(['hi'])
    expect(chat).toMatchObject({ working: true, running: true, model: 'opus' })

    const earlier = async (query: string): Promise<Response> => {
      const reply = await testApp.app.inject({
        url: `${url}/earlier${query}`,
        headers: LOOPBACK_HEADERS,
      })
      return new Response(reply.body, { status: reply.statusCode })
    }
    expect(await (await earlier('?before=0')).json()).toEqual({
      transcript: `${SESSION_ID}.jsonl`,
      messages: [],
      hasMore: false,
    })
    expect((await earlier('?before=x')).status).toBe(400)
    expect((await earlier('')).status).toBe(400)
  })

  it('a pasted image is served back from the transcript by its chat id', async () => {
    const { testApp, devRepoPath } = await setup()
    const folder = join(testApp.homeDir, '.claude', 'projects', claudeProjectDirName(devRepoPath))
    mkdirSync(folder, { recursive: true })
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47])
    const imageLine = `${JSON.stringify({
      type: 'user',
      message: {
        content: [
          {
            type: 'image',
            source: { type: 'base64', media_type: 'image/png', data: png.toString('base64') },
          },
          { type: 'text', text: 'look' },
        ],
      },
    })}\n`
    writeFileSync(join(folder, `${SESSION_ID}.jsonl`), PROMPT_LINE + imageLine)
    await post(testApp, 'resume', { sessionId: SESSION_ID })
    const chat = await testApp.app.inject({
      url: '/api/workspace/sessions/claude/chat',
      headers: LOOPBACK_HEADERS,
    })
    const image = chat.json<ChatView>().messages.find((message) => message.isImage)
    expect(image?.id).toBe(Buffer.byteLength(PROMPT_LINE) * 100)
    const get = (path: string): Promise<LightMyRequestResponse> =>
      testApp.app.inject({ url: `/api/workspace/sessions/${path}`, headers: LOOPBACK_HEADERS })
    const reply = await get(`claude/chat/images/${String(image?.id)}`)
    expect(reply.statusCode).toBe(200)
    expect(reply.headers['content-type']).toBe('image/png')
    expect(reply.rawPayload).toEqual(png)
    // The text block of the same line, a line that is no prompt, a bad id and an unknown session.
    expect((await get(`claude/chat/images/${String((image?.id ?? 0) + 1)}`)).statusCode).toBe(404)
    expect((await get('claude/chat/images/0')).statusCode).toBe(404)
    expect((await get('claude/chat/images/12x')).statusCode).toBe(404)
    expect((await get(`ghost/chat/images/${String(image?.id)}`)).statusCode).toBe(404)
  })

  it('past-chats lists the folder chats and resume points the session at one', async () => {
    const { testApp, devRepoPath } = await setup()
    const folder = join(testApp.homeDir, '.claude', 'projects', claudeProjectDirName(devRepoPath))
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, `${SESSION_ID}.jsonl`), PROMPT_LINE)
    const url = '/api/workspace/sessions/claude/past-chats'
    const list = await testApp.app.inject({ url, headers: LOOPBACK_HEADERS })
    expect(list.json<readonly PastChat[]>()).toMatchObject([
      { id: SESSION_ID, title: 'hi', current: false },
    ])
    const ghost = await testApp.app.inject({
      url: '/api/workspace/sessions/ghost/past-chats',
      headers: LOOPBACK_HEADERS,
    })
    expect(ghost.statusCode).toBe(404)

    expect((await post(testApp, 'resume', { sessionId: 'nope' })).statusCode).toBe(400)
    const missing = await post(testApp, 'resume', {
      sessionId: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
    })
    expect(missing.statusCode).toBe(404)
    expect(missing.json()).toEqual({ ok: false, error: { code: 'chatNotFound' } })
    expect((await post(testApp, 'resume', { sessionId: SESSION_ID })).json()).toEqual({ ok: true })
    const chat = await testApp.app.inject({
      url: '/api/workspace/sessions/claude/chat',
      headers: LOOPBACK_HEADERS,
    })
    expect(chat.json<ChatView>().messages.map((message) => message.text)).toEqual(['hi'])
  })

  it('a waiting prompt can be held and taken back; one that is gone answers 409', async () => {
    const { testApp } = await setup()
    await post(testApp, 'prompt', { text: 'go' })
    await post(testApp, 'prompt', { text: 'next' })
    const waiting = async (): Promise<ChatView['waiting']> => {
      const url = '/api/workspace/sessions/claude/chat'
      const reply = await testApp.app.inject({ url, headers: LOOPBACK_HEADERS })
      return reply.json<ChatView>().waiting
    }
    const [sent] = await waiting()
    expect(sent).toMatchObject({ text: 'next', images: 0, held: false })
    expect((await post(testApp, `waiting/${sent?.id ?? ''}/hold`, {})).statusCode).toBe(200)
    await post(testApp, 'prompt', { text: 'last', later: true })
    const held = await waiting()
    expect(held.map((item) => [item.text, item.held])).toEqual([
      ['next', true],
      ['last', true],
    ])
    const take = `waiting/${held[0]?.id ?? ''}/take`
    expect((await post(testApp, take, {})).json()).toEqual({ ok: true, text: 'next', images: [] })
    const again = await post(testApp, take, {})
    expect(again.statusCode).toBe(409)
    expect(again.json()).toEqual({ ok: false, error: { code: 'promptTaken' } })
    expect((await post(testApp, `waiting/${held[1]?.id ?? ''}/now`, {})).statusCode).toBe(200)
    expect((await post(testApp, 'waiting/x/other', {})).statusCode).toBe(404)
  })

  it('the terminal and hook routes are gone (404)', async () => {
    const { testApp } = await setup()
    const replies = await Promise.all([
      testApp.app.inject({ url: '/api/terminal/claude', headers: LOOPBACK_HEADERS }),
      post(testApp, 'key', { key: 'escape' }),
      testApp.app.inject({
        method: 'POST',
        url: '/api/hooks/token/claude',
        headers: LOOPBACK_HEADERS,
        payload: {},
      }),
    ])
    expect(replies.map((reply) => reply.statusCode)).toEqual([404, 404, 404])
  })
})

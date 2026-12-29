import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AgentMode } from '@workmate/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FakeClaudeAgent } from '../testing/fakeAgent.js'
import {
  AgentSession,
  BACKGROUND_SETTLE_MS,
  CONTINUE_AFTER_UPDATE,
  type AgentSessionDeps,
  type SessionDirectory,
} from './agentSession.js'
import { WorkspaceStartError } from './workspaceStartError.js'

interface Built {
  readonly session: AgentSession
  readonly agent: FakeClaudeAgent
  readonly counts: { attention: number; change: number }
  readonly savedIds: string[]
}

function build(overrides: Partial<AgentSessionDeps> = {}): Built {
  const agent = new FakeClaudeAgent()
  const counts = { attention: 0, change: 0 }
  const savedIds: string[] = []
  const session = new AgentSession({
    name: 'claude',
    agent,
    directory: (): SessionDirectory => ({ path: tmpdir(), fallback: null }),
    resumeId: () => null,
    continueLatest: () => false,
    mode: (): AgentMode => 'default',
    onChange: () => {
      counts.change += 1
    },
    onAttention: () => {
      counts.attention += 1
    },
    onSessionId: (_cwd, sessionId) => {
      savedIds.push(sessionId)
    },
    ...overrides,
  })
  return { session, agent, counts, savedIds }
}

describe('AgentSession: the API refuses the Claude Code version', () => {
  const REFUSED = { type: 'turnEnded', ok: true, queued: 0, requiredVersion: '2.1.355' } as const

  function buildUpdating() {
    const installs: { version: string; done: (updated: boolean) => void }[] = []
    const built = build({
      updateClaude: (version) =>
        new Promise((resolve) => {
          installs.push({ version, done: resolve })
        }),
    })
    const finish = async (updated: boolean): Promise<void> => {
      installs.at(-1)?.done(updated)
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    return { ...built, installs, finish }
  }

  it('installs the version, then goes on in a new process with the prompts sent meanwhile', async () => {
    const { session, agent, installs, finish } = buildUpdating()
    session.send('hi')
    await session.setMode('plan')
    const refused = agent.last()
    refused.emit(REFUSED)
    expect(installs.map((install) => install.version)).toEqual(['2.1.355'])
    expect(session.state).toMatchObject({ working: true, finished: false, updatingTo: '2.1.355' })
    session.send('and this')
    expect(agent.handles).toHaveLength(1)
    await finish(true)
    expect(refused.closed).toBe(true)
    expect(agent.handles).toHaveLength(2)
    expect(agent.last().options.mode).toBe('plan')
    expect(agent.last().sent).toEqual([CONTINUE_AFTER_UPDATE, 'and this'])
    expect(session.state).toMatchObject({ working: true, updatingTo: null })
  })

  it('waits for the queued prompts to be refused too', () => {
    const { session, agent, installs } = buildUpdating()
    session.send('one')
    session.send('two')
    agent.last().emit({ ...REFUSED, queued: 1 })
    expect(installs).toHaveLength(0)
    agent.last().emit(REFUSED)
    expect(installs).toHaveLength(1)
  })

  it('does not update again when the new version is refused as well', async () => {
    const { session, agent, installs, finish } = buildUpdating()
    session.send('hi')
    agent.last().emit(REFUSED)
    await finish(true)
    agent.last().emit(REFUSED)
    expect(installs).toHaveLength(1)
    expect(session.state).toMatchObject({ working: false, finished: true, updatingTo: null })
  })

  it('a failed update ends the turn, and the next refusal tries again', async () => {
    const { session, agent, installs, finish } = buildUpdating()
    session.send('hi')
    agent.last().emit(REFUSED)
    await finish(false)
    expect(agent.handles).toHaveLength(1)
    expect(session.state).toMatchObject({
      running: false,
      working: false,
      finished: true,
      quiet: false,
    })
    session.send('again')
    agent.last().emit(REFUSED)
    expect(installs).toHaveLength(2)
  })

  it('Stop during the update does not go on, and a closed session starts nothing', async () => {
    const stopped = buildUpdating()
    stopped.session.send('hi')
    stopped.agent.last().emit(REFUSED)
    await stopped.session.interrupt()
    await stopped.finish(true)
    expect(stopped.agent.handles).toHaveLength(1)
    expect(stopped.session.state.working).toBe(false)

    const closed = buildUpdating()
    closed.session.send('hi')
    closed.agent.last().emit(REFUSED)
    closed.session.dispose()
    await closed.finish(true)
    expect(closed.agent.handles).toHaveLength(1)
    expect(closed.agent.last().closed).toBe(true)
  })
})

describe('AgentSession', () => {
  it('the first send starts the agent in the session folder and later sends reuse it', () => {
    const folder = mkdtempSync(join(tmpdir(), 'agent-'))
    const { session, agent, counts } = build({
      directory: () => ({ path: folder, fallback: null }),
    })
    session.send('one')
    session.send('two')
    expect(agent.handles).toHaveLength(1)
    expect(agent.last().options.cwd).toBe(folder)
    expect(agent.last().sent).toEqual(['one', 'two'])
    expect(session.state).toMatchObject({ running: true, working: true, cwd: folder })
    expect(counts.attention).toBe(1)
  })

  it('a saved session id resumes, otherwise the main ticket session continues the latest', () => {
    const saved = build({ resumeId: () => 'saved-id', continueLatest: () => true })
    saved.session.send('hi')
    expect(saved.agent.last().options).toMatchObject({ resume: 'saved-id', continueLatest: false })

    const latest = build({ continueLatest: () => true })
    latest.session.send('hi')
    expect(latest.agent.last().options).toMatchObject({ resume: null, continueLatest: true })
  })

  it('an old chat resumes on the newest model of its family, unless another was picked', async () => {
    const saved = build({ savedModel: () => 'claude-opus-5-5' })
    saved.session.send('hi')
    expect(saved.agent.last().options.model).toBe('opus')

    const picked = build({ savedModel: () => 'claude-opus-5-5' })
    await picked.session.setModel('sonnet')
    picked.session.send('hi')
    expect(picked.agent.last().options.model).toBe('sonnet')

    const fresh = build({ savedModel: () => null })
    fresh.session.send('hi')
    expect(fresh.agent.last().options.model).toBeNull()
  })

  it('a missing worktree throws worktreeMissing and starts nothing', () => {
    const missing = join(tmpdir(), 'agent-missing-worktree')
    const { session, agent } = build({ directory: () => ({ path: missing, fallback: null }) })
    expect(() => {
      session.send('hi')
    }).toThrow(new WorkspaceStartError('worktreeMissing'))
    expect(agent.handles).toHaveLength(0)
    expect(session.state.running).toBe(false)
  })

  it('a tool call becomes a request, and answering it resolves the agent call and clears it', async () => {
    const { session, agent, counts } = build()
    session.send('hi')
    const attention = counts.attention
    const { call, decision } = agent.last().toolCall('Bash', { command: 'ls' }, true)
    expect(session.state.requests).toMatchObject([
      { id: call.id, kind: 'permission', detail: 'ls' },
    ])
    expect(counts.attention).toBe(attention + 1)
    expect(session.answer('nope', { kind: 'allow', always: false })).toBe('notFound')
    expect(session.answer(call.id, { kind: 'allow', always: true })).toBe('ok')
    await expect(decision).resolves.toEqual({ kind: 'allow', always: true })
    expect(session.state.requests).toEqual([])
  })

  it('a wrong-kind answer is invalid and keeps the request open', () => {
    const { session, agent } = build()
    session.send('hi')
    const { call } = agent.last().toolCall('ExitPlanMode', { plan: 'Plan' })
    expect(session.answer(call.id, { kind: 'allow', always: false })).toBe('invalid')
    expect(session.state.requests).toHaveLength(1)
  })

  it('turnEnded clears working and sets finished until seen', () => {
    const { session, agent } = build()
    session.send('hi')
    agent.last().emit({ type: 'turnEnded', ok: true })
    expect(session.state).toMatchObject({ running: true, working: false, finished: true })
    session.seen()
    expect(session.state.finished).toBe(false)
  })

  it('a turn only the app prompted finishes quietly; a prompt of the user in it makes it loud', () => {
    const { session, agent } = build()
    session.send('analyze the thread', [], true)
    agent.last().emit({ type: 'turnEnded', ok: true })
    expect(session.state).toMatchObject({ finished: true, quiet: true })
    session.send('analyze again', [], true)
    session.send('and fix the bug')
    agent.last().emit({ type: 'turnEnded', ok: true, queued: 0 })
    expect(session.state).toMatchObject({ finished: true, quiet: false })
  })

  it('a turn nobody prompted (a background task reporting) does not set finished again', () => {
    const { session, agent } = build()
    session.send('hi')
    agent.last().emit({ type: 'turnEnded', ok: true })
    session.seen()
    agent.last().emit({ type: 'turnEnded', ok: true })
    expect(session.state).toMatchObject({ working: false, finished: false })
  })

  it('keeps the live background tasks after the turn ends, and drops them when the process exits', () => {
    const { session, agent } = build()
    session.send('review the plan')
    expect(session.state.background).toEqual([])
    // The main turn hands the review to a background subagent and ends; the subagent keeps running.
    agent.last().emit({
      type: 'backgroundTasks',
      tasks: [{ id: 'task-1', description: 'Independent plan review: plan.md' }],
    })
    agent.last().emit({ type: 'turnEnded', ok: true })
    expect(session.state).toMatchObject({
      working: false,
      background: ['Independent plan review: plan.md'],
    })
    agent.last().emit({ type: 'backgroundTasks', tasks: [] })
    expect(session.state.background).toEqual([])
    agent
      .last()
      .emit({ type: 'backgroundTasks', tasks: [{ id: 'task-1', description: 'npm install' }] })
    agent.last().emit({ type: 'exited', error: null })
    expect(session.state.background).toEqual([])
  })

  it('counts the Stop hooks running after the reply until the turn ends', () => {
    const { session, agent } = build()
    session.send('hi')
    agent.last().emit({ type: 'stopHook', id: 'a', running: true })
    agent.last().emit({ type: 'stopHook', id: 'b', running: true })
    expect(session.state).toMatchObject({ working: true, stopHooks: 2 })
    agent.last().emit({ type: 'stopHook', id: 'a', running: false })
    expect(session.state.stopHooks).toBe(1)
    // The turn ends after its hooks; one whose end was lost is not left counted.
    agent.last().emit({ type: 'turnEnded', ok: true })
    expect(session.state).toMatchObject({ working: false, stopHooks: 0 })
  })

  it('a turn Claude starts by itself shows as working until it ends', () => {
    const { session, agent } = build()
    session.send('hi')
    agent.last().emit({ type: 'turnEnded', ok: true })
    session.seen()
    // A finished background task wakes Claude: no prompt, but it works.
    agent.last().emit({ type: 'busy', busy: true })
    expect(session.state).toMatchObject({ working: true, finished: false })
    agent.last().emit({ type: 'turnEnded', ok: true })
    agent.last().emit({ type: 'busy', busy: false })
    expect(session.state).toMatchObject({ working: false, finished: false })
  })

  it('the busy signal of a prompted turn changes nothing on its own', () => {
    const { session, agent } = build()
    session.send('hi')
    agent.last().emit({ type: 'busy', busy: true })
    agent.last().emit({ type: 'turnEnded', ok: true })
    expect(session.state).toMatchObject({ working: false, finished: true })
    agent.last().emit({ type: 'busy', busy: false })
    expect(session.state).toMatchObject({ working: false, finished: true })
  })

  describe('a turn that hands work to a background subagent', () => {
    afterEach(() => {
      vi.useRealTimers()
    })

    function handOff(): Built {
      const built = build()
      built.session.send('review the plan')
      built.agent
        .last()
        .emit({ type: 'backgroundTasks', tasks: [{ id: 'task-1', description: 'Plan review' }] })
      built.agent.last().emit({ type: 'turnEnded', ok: true })
      return built
    }

    it('is not finished while the subagent runs', () => {
      const { session } = handOff()
      expect(session.state).toMatchObject({ working: false, finished: false })
    })

    it('finishes when the turn reading the subagent result ends', () => {
      vi.useFakeTimers()
      const { session, agent } = handOff()
      agent.last().emit({ type: 'backgroundTasks', tasks: [] })
      agent.last().emit({ type: 'message' })
      vi.advanceTimersByTime(BACKGROUND_SETTLE_MS)
      expect(session.state.finished).toBe(false)
      agent.last().emit({ type: 'turnEnded', ok: true })
      expect(session.state).toMatchObject({ finished: true, quiet: false })
    })

    it('waits for a second subagent the report-back turn starts', () => {
      const { session, agent } = handOff()
      agent.last().emit({ type: 'backgroundTasks', tasks: [] })
      agent.last().emit({ type: 'message' })
      agent
        .last()
        .emit({ type: 'backgroundTasks', tasks: [{ id: 'task-1', description: 'Impl review' }] })
      agent.last().emit({ type: 'turnEnded', ok: true })
      expect(session.state.finished).toBe(false)
      agent.last().emit({ type: 'backgroundTasks', tasks: [] })
      agent.last().emit({ type: 'message' })
      agent.last().emit({ type: 'turnEnded', ok: true })
      expect(session.state.finished).toBe(true)
    })

    it('finishes on its own when no report-back turn comes', () => {
      vi.useFakeTimers()
      const { session, agent } = handOff()
      agent.last().emit({ type: 'backgroundTasks', tasks: [] })
      vi.advanceTimersByTime(BACKGROUND_SETTLE_MS - 1)
      expect(session.state.finished).toBe(false)
      vi.advanceTimersByTime(1)
      expect(session.state.finished).toBe(true)
    })

    it('a new prompt takes over: its own turn end decides', () => {
      vi.useFakeTimers()
      const { session, agent } = handOff()
      session.send('and also this')
      agent.last().emit({ type: 'backgroundTasks', tasks: [] })
      vi.advanceTimersByTime(BACKGROUND_SETTLE_MS)
      expect(session.state).toMatchObject({ working: true, finished: false })
      agent.last().emit({ type: 'turnEnded', ok: true })
      expect(session.state.finished).toBe(true)
    })
  })

  it('a prompt sent mid-turn keeps working until its own turn ends', () => {
    const { session, agent } = build()
    session.send('one')
    session.send('two')
    agent.last().emit({ type: 'turnEnded', ok: true })
    expect(session.state).toMatchObject({ working: true, finished: false })
    agent.last().emit({ type: 'turnEnded', ok: true })
    expect(session.state).toMatchObject({ working: false, finished: true })
  })

  it('a prompt folded into the running turn ends working with that turn', () => {
    const { session, agent } = build()
    session.send('one')
    session.send('two')
    agent.last().emit({ type: 'turnEnded', ok: true, queued: 0 })
    expect(session.state).toMatchObject({ working: false, finished: true })
  })

  it('a prompt the SDK still holds keeps working until its turn ends', () => {
    const { session, agent } = build()
    session.send('one')
    session.send('two')
    agent.last().emit({ type: 'turnEnded', ok: true, queued: 1 })
    expect(session.state).toMatchObject({ working: true, finished: false })
    agent.last().emit({ type: 'turnEnded', ok: true, queued: 0 })
    expect(session.state).toMatchObject({ working: false, finished: true })
  })

  it('exited denies open requests and the next send starts a new process', async () => {
    const { session, agent, savedIds } = build()
    session.send('hi')
    agent.last().emit({ type: 'init', sessionId: 's-1', model: 'opus', mode: 'plan' })
    expect(savedIds).toEqual(['s-1'])
    expect(session.state).toMatchObject({ sessionId: 's-1', model: 'opus', mode: 'plan' })
    const { decision } = agent.last().toolCall('Bash', { command: 'ls' })
    agent.last().emit({ type: 'exited', error: null })
    await expect(decision).resolves.toEqual({ kind: 'deny', message: 'Session ended.' })
    expect(session.state).toMatchObject({ running: false, working: false, requests: [] })
    session.send('again')
    expect(agent.handles).toHaveLength(2)
    expect(agent.last().sent).toEqual(['again'])
  })

  it('dispose closes the agent and refuses later sends', async () => {
    const { session, agent } = build()
    session.send('hi')
    const { decision } = agent.last().toolCall('Bash', { command: 'ls' })
    session.dispose()
    expect(agent.last().closed).toBe(true)
    await expect(decision).resolves.toMatchObject({ kind: 'deny' })
    expect(() => {
      session.send('again')
    }).toThrow(new WorkspaceStartError('sessionNotFound'))
    expect(agent.handles).toHaveLength(1)
  })

  it('setMode before the first start is used by the start; while running it calls the handle', async () => {
    const { session, agent } = build()
    await session.setMode('acceptEdits')
    expect(session.state.mode).toBe('acceptEdits')
    session.send('hi')
    expect(agent.last().options.mode).toBe('acceptEdits')
    await session.setMode('plan')
    expect(agent.last().modes).toEqual(['plan'])
    expect(session.state.mode).toBe('plan')
  })

  it('a quiet prompt (a Teams analysis) runs at once in the mode the session is in, with no switch', () => {
    const { session, agent } = build({ mode: () => 'bypassPermissions' })
    session.send('analyze the thread', [], true)
    expect(agent.last().sent).toEqual(['analyze the thread'])
    expect(agent.last().modes).toEqual([])
    expect(session.state.mode).toBe('bypassPermissions')
  })

  it('a prompt of the user is sent at once in bypass mode', () => {
    const { session, agent } = build({ mode: () => 'bypassPermissions' })
    session.send('fix the bug')
    expect(agent.last().sent).toEqual(['fix the bug'])
    expect(agent.last().modes).toEqual([])
  })
})

describe('AgentSession: prompts sent while Claude works', () => {
  const ENDED = { type: 'turnEnded', ok: true, queued: 0 } as const

  function working() {
    const built = build()
    built.session.send('first')
    return { ...built, handle: built.agent.last() }
  }

  function waitingOf(session: AgentSession): readonly (readonly [string, boolean])[] {
    return session.state.waiting.map(({ text, held }) => [text, held] as const)
  }

  function idOf(session: AgentSession, text: string): string {
    return session.state.waiting.find((item) => item.text === text)?.id ?? ''
  }

  it('lists a prompt until Claude reads it', () => {
    const { session, handle } = working()
    expect(session.state.waiting).toEqual([])
    session.send('second')
    expect(waitingOf(session)).toEqual([['second', false]])
    handle.emit({ type: 'promptTaken', id: handle.sentIds[1] ?? '' })
    expect(session.state.waiting).toEqual([])
  })

  it('sends the ones for later one turn at a time, and finishes after the last', () => {
    const { session, handle } = working()
    session.sendLater('a')
    session.sendLater('b')
    expect(handle.sent).toEqual(['first'])
    handle.emit(ENDED)
    expect(handle.sent).toEqual(['first', 'a'])
    expect(session.state).toMatchObject({ working: true, finished: false })
    expect(waitingOf(session)).toEqual([['b', true]])
    handle.emit(ENDED)
    handle.emit(ENDED)
    expect(handle.sent).toEqual(['first', 'a', 'b'])
    expect(session.state).toMatchObject({ working: false, finished: true, waiting: [] })
  })

  it('keeps them after Stop and after a failed turn, until the next turn ends', async () => {
    const { session, handle } = working()
    session.sendLater('a')
    await session.interrupt()
    handle.emit(ENDED)
    expect(waitingOf(session)).toEqual([['a', true]])
    session.send('again')
    handle.emit({ ...ENDED, ok: false })
    expect(waitingOf(session)).toEqual([['a', true]])
    expect(await session.sendNow(idOf(session, 'a'))).toBe(true)
    expect(handle.sent).toEqual(['first', 'again', 'a'])
    expect(session.state).toMatchObject({ working: true, waiting: [] })
  })

  it('takes a prompt back, with its images, unless Claude has read it', async () => {
    const { session, handle } = working()
    const images = [{ mediaType: 'image/png', data: 'AAA' }] as const
    session.send('look', images)
    expect(await session.takeBack(idOf(session, 'look'))).toMatchObject({ text: 'look', images })
    expect(handle.takenBack).toEqual([handle.sentIds[1]])
    expect(session.state.waiting).toEqual([])
    session.send('late')
    handle.readsAtOnce = true
    expect(await session.takeBack(idOf(session, 'late'))).toBeNull()
    expect(await session.takeBack('unknown')).toBeNull()
  })

  it('holds a prompt that was on its way', async () => {
    const { session, handle } = working()
    session.send('second')
    expect(await session.hold(idOf(session, 'second'))).toBe(true)
    expect(waitingOf(session)).toEqual([['second', true]])
    handle.emit(ENDED)
    expect(handle.sent).toEqual(['first', 'second', 'second'])
  })

  it('send now cuts the turn short for that prompt, ahead of the others', async () => {
    const { session, handle } = working()
    session.sendLater('a')
    session.sendLater('b')
    await session.sendNow(idOf(session, 'b'))
    expect(handle.interrupts).toBe(1)
    handle.emit({ ...ENDED, ok: false })
    expect(handle.sent).toEqual(['first', 'b'])
    expect(waitingOf(session)).toEqual([['a', true]])
    expect(session.state).toMatchObject({ working: true, finished: false })
  })

  it('sends a prompt taken back for send now under a new id', async () => {
    const { session, handle } = working()
    session.send('second')
    await session.sendNow(idOf(session, 'second'))
    handle.emit({ ...ENDED, ok: false })
    expect(handle.sent).toEqual(['first', 'second', 'second'])
    expect(new Set(handle.sentIds).size).toBe(3)
  })

  it('keeps what Claude had not read when its process ends', () => {
    const { session, handle } = working()
    session.send('second')
    handle.emit({ type: 'exited', error: null })
    expect(waitingOf(session)).toEqual([['second', true]])
  })
})

describe('AgentSession: a question beside the chat', () => {
  it('starts a stopped Claude with no turn, and the next prompt goes to the same one', async () => {
    const { session, agent } = build({ resumeId: () => 'saved-id' })
    expect(await session.askAside('why?', [])).toBe('Because.')
    expect(agent.last().options.resume).toBe('saved-id')
    expect(session.state).toMatchObject({ running: true, working: false, finished: false })
    session.send('go on')
    expect(agent.handles).toHaveLength(1)
    expect(agent.last().sent).toEqual(['go on'])
  })

  it('leaves the turn that runs as it is', async () => {
    const { session, agent } = build()
    session.send('work')
    await session.askAside('why?', [])
    expect(session.state).toMatchObject({ working: true, waiting: [] })
    expect(agent.last().sent).toEqual(['work'])
  })
})

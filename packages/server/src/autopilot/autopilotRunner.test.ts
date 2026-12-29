import type { AutopilotProposal } from '@workmate/core'
import { describe, expect, it } from 'vitest'
import type { GitResult } from '../workspace/git.js'
import { AutopilotRunner, fixBuildLine, type AutopilotRunnerDeps } from './autopilotRunner.js'

const OK_GIT: GitResult = { ok: true, stdout: '', stderr: '', exitCode: 0, timedOut: false }

class Harness {
  readonly lines: { ticketKey: string; line: string }[] = []
  readonly gitCalls: { cwd: string; args: readonly string[] }[] = []
  readonly outcomes: { proposal: AutopilotProposal; outcome: string }[] = []
  readonly started: string[] = []
  readonly queued: { date: string; keys: readonly string[] }[] = []
  canTouch = true
  settled = true
  gitOk = true

  create(): AutopilotRunner {
    const deps: AutopilotRunnerDeps = {
      queueLine: (ticketKey, line) => {
        this.lines.push({ ticketKey, line })
        return Promise.resolve()
      },
      start: (key) => {
        this.started.push(`start ${key}`)
        return Promise.resolve({ ok: true })
      },
      fixBug: (key) => {
        this.started.push(`fix ${key}`)
        return Promise.resolve({ ok: false })
      },
      isQcBug: (key) => key === 'MDP-9',
      queueDay: (date, keys) => {
        this.queued.push({ date, keys })
        return Promise.resolve({ ok: true })
      },
      git: (cwd, args) => {
        this.gitCalls.push({ cwd, args })
        const stdout = args[0] === 'branch' ? 'MDP-1\n' : ''
        return Promise.resolve({ ...OK_GIT, ok: this.gitOk, stdout })
      },
      canTouch: () => Promise.resolve(this.canTouch),
      settled: () => Promise.resolve(this.settled),
      onOutcome: (proposal, outcome) => {
        this.outcomes.push({ proposal, outcome })
      },
    }
    return new AutopilotRunner(deps)
  }
}

describe('AutopilotRunner', () => {
  it('hands pr-refresh to Claude and judges it when the turn that got it ends', async () => {
    const h = new Harness()
    const runner = h.create()
    const refresh: AutopilotProposal = { ticketKey: 'MDP-1', action: 'refreshBehind' }

    expect(await runner.run(refresh)).toBe('handed')
    expect(h.lines).toEqual([{ ticketKey: 'MDP-1', line: 'pr-refresh MDP-1' }])
    await runner.turnEnded('MDP-1') // a turn before the line went out
    expect(h.outcomes).toEqual([])

    runner.lineSent('MDP-1', 'pr-refresh MDP-1')
    h.settled = false
    await runner.turnEnded('MDP-1')
    await runner.turnEnded('MDP-1')

    expect(h.outcomes).toEqual([{ proposal: refresh, outcome: 'failed' }])
  })

  it('asks Claude to fix a failed build by its PR link', async () => {
    const h = new Harness()
    await h.create().run({ ticketKey: 'MDP-1', action: 'fixBuild', detail: 'https://pr/1' })

    expect(h.lines).toEqual([{ ticketKey: 'MDP-1', line: fixBuildLine('https://pr/1') }])
  })

  it('pulls fast-forward only and pushes, only when the worktree may be touched', async () => {
    const h = new Harness()
    const runner = h.create()

    expect(await runner.run({ ticketKey: 'MDP-1', action: 'pullBranch', detail: 'C:/wt' })).toBe(
      'done',
    )
    expect(await runner.run({ ticketKey: 'MDP-1', action: 'pushBranch', detail: 'C:/wt' })).toBe(
      'done',
    )
    h.canTouch = false
    expect(await runner.run({ ticketKey: 'MDP-1', action: 'pushBranch', detail: 'C:/wt' })).toBe(
      'failed',
    )

    expect(h.gitCalls).toEqual([
      { cwd: 'C:/wt', args: ['branch', '--show-current'] },
      { cwd: 'C:/wt', args: ['pull', '--ff-only', '--quiet', 'origin', 'MDP-1'] },
      { cwd: 'C:/wt', args: ['branch', '--show-current'] },
      { cwd: 'C:/wt', args: ['push', '--quiet', 'origin', 'MDP-1'] },
    ])
  })

  it('starts a new ticket, or fixes a QC bug', async () => {
    const h = new Harness()
    const runner = h.create()

    expect(await runner.run({ ticketKey: 'MDP-1', action: 'startTicket' })).toBe('done')
    expect(await runner.run({ ticketKey: 'MDP-9', action: 'startTicket' })).toBe('failed')
    expect(h.started).toEqual(['start MDP-1', 'fix MDP-9'])
  })

  it('queues the suggested tickets on the day they were suggested for', async () => {
    const h = new Harness()
    const runner = h.create()

    await runner.run({ ticketKey: '2026-12-21', action: 'logDay', detail: 'MDP-1,MDP-2' })

    expect(h.queued).toEqual([{ date: '2026-12-21', keys: ['MDP-1', 'MDP-2'] }])
    expect(await runner.run({ ticketKey: '2026-12-21', action: 'logDay' })).toBe('failed')
  })
})

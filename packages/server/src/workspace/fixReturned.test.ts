import type { OpenOutcome } from '@workmate/core'
import { describe, expect, it } from 'vitest'
import type { PromptOutcome } from '../teams/teamsHandOff.js'
import { boardWith, makeTicket } from '../testing/fakes.js'
import { ReturnedFixer } from './fixReturned.js'

function rig(options: { status?: string; open?: OpenOutcome; prompt?: PromptOutcome } = {}) {
  const calls: string[] = []
  const fixer = new ReturnedFixer({
    board: {
      snapshot: () =>
        boardWith({
          inProgress: { 'MDP-1': makeTicket('MDP-1', { status: options.status ?? 'QA Failed' }) },
        }),
    },
    workspace: {
      open: (key, recreate) => {
        calls.push(`open ${key} ${String(recreate)}`)
        return Promise.resolve(options.open ?? { ok: true, warning: null })
      },
      prompt: (session, text) => {
        calls.push(`prompt ${session}: ${text.slice(0, 44)}`)
        return options.prompt ?? 'sent'
      },
    },
    timesheet: {
      queueToday: (keys) => {
        calls.push(`queue ${keys.join(',')}`)
        return Promise.resolve()
      },
    },
    flow: () => ({
      preWorkStatuses: ['In Progress'],
      reworkStatuses: ['In Progress', 'QA Failed'],
      readyToTestPath: [],
      developerStatuses: [],
    }),
    logError: () => undefined,
  })
  return { fixer, calls }
}

describe('ReturnedFixer.fix', () => {
  it('opens the ticket, tells its Claude why, and queues it for the timesheet', async () => {
    const { fixer, calls } = rig()
    expect(await fixer.fix('MDP-1')).toEqual({ ok: true })
    expect(calls).toEqual([
      'open MDP-1 true',
      'prompt MDP-1: QC sent MDP-1 back (Jira status "QA Failed")',
      'queue MDP-1',
    ])
  })

  it('refuses a ticket QC did not send back, or that is not In progress', async () => {
    const { fixer, calls } = rig({ status: 'In Progress' })
    expect(await fixer.fix('MDP-1')).toEqual({ ok: false, error: { code: 'notReturned' } })
    expect(await fixer.fix('MDP-2')).toEqual({ ok: false, error: { code: 'notReturned' } })
    expect(calls).toEqual([])
  })

  it('says why when the worktree or Claude could not take it, and queues nothing', async () => {
    const noTree = rig({ open: { ok: false, error: { code: 'worktreeFailed' } } })
    expect(await noTree.fixer.fix('MDP-1')).toEqual({
      ok: false,
      error: { code: 'worktreeFailed' },
    })
    const waiting = rig({ prompt: 'waiting' })
    expect(await waiting.fixer.fix('MDP-1')).toEqual({
      ok: false,
      error: { code: 'claudeWaiting' },
    })
    expect(waiting.calls).toHaveLength(2)
  })
})

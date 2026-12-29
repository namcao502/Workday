import type { AutopilotProposal } from '@workmate/core'
import { describe, expect, it } from 'vitest'
import {
  PUSH_AFTER_MS,
  SCAN_EVERY_MS,
  worktreeAction,
  WorktreeWatch,
  type WorktreeState,
} from './worktreeWatch.js'

const NOW = 10_000_000
const OLD = NOW - PUSH_AFTER_MS
const state = (change: Partial<WorktreeState>): WorktreeState => ({
  head: 'a1',
  ahead: 0,
  behind: 0,
  lastCommitAt: OLD,
  ...change,
})

describe('worktreeAction', () => {
  it('pulls when only the remote moved, pushes old commits when only this side did', () => {
    expect(worktreeAction(state({ behind: 2 }), NOW)).toBe('pullBranch')
    expect(worktreeAction(state({ ahead: 1 }), NOW)).toBe('pushBranch')
    expect(worktreeAction(state({ ahead: 1, lastCommitAt: NOW - 60_000 }), NOW)).toBeNull()
    expect(worktreeAction(state({ ahead: 1, behind: 1 }), NOW)).toBeNull() // diverged: pr-refresh's job
    expect(worktreeAction(state({ ahead: null, behind: null }), NOW)).toBeNull()
    expect(worktreeAction(state({}), NOW)).toBeNull()
  })
})

describe('WorktreeWatch', () => {
  function harness(states: Record<string, WorktreeState>, touchable = true) {
    let clock = NOW
    const proposed: AutopilotProposal[] = []
    const fetched: string[] = []
    const watch = new WorktreeWatch({
      workingKeys: () => ['MDP-1'],
      worktreesOf: () => Promise.resolve(Object.keys(states)),
      fetch: (cwd) => {
        fetched.push(cwd)
        return Promise.resolve(true)
      },
      read: (cwd) => Promise.resolve(states[cwd] ?? state({})),
      canTouch: () => Promise.resolve(touchable),
      handles: () => true,
      propose: (proposals) => {
        proposed.push(...proposals)
        return Promise.resolve()
      },
      now: () => clock,
      logError: () => undefined,
    })
    const later = (): void => {
      clock += SCAN_EVERY_MS
    }
    return { watch, proposed, fetched, states, later }
  }

  it('fetches each worktree and proposes once per branch state', async () => {
    const { watch, proposed, fetched, states, later } = harness({
      'C:/be': state({ behind: 2 }),
      'C:/fe': state({ ahead: 1 }),
    })

    await watch.scan()
    await watch.scan() // too soon: nothing read
    later()
    await watch.scan()
    expect(fetched).toEqual(['C:/be', 'C:/fe', 'C:/be', 'C:/fe'])
    expect(proposed).toEqual([
      { ticketKey: 'MDP-1', action: 'pullBranch', detail: 'C:/be' },
      { ticketKey: 'MDP-1', action: 'pushBranch', detail: 'C:/fe' },
    ])

    states['C:/be'] = state({ behind: 3 })
    later()
    await watch.scan()
    expect(proposed).toHaveLength(3)
  })

  it('leaves a worktree with uncommitted work or a busy Claude alone', async () => {
    const { watch, proposed } = harness({ 'C:/be': state({ behind: 2 }) }, false)

    await watch.scan()

    expect(proposed).toEqual([])
  })
})

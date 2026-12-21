import { describe, expect, it } from 'vitest'
import { behindTargets, newlyBehind } from './prBehind.js'
import type { TrackedPr } from './prTracking.js'

function tracked(overrides: Partial<TrackedPr> = {}): TrackedPr {
  return {
    status: 'active',
    repository: 'Backend-DotNet',
    url: 'https://dev.azure.com/o/p/_git/Backend-DotNet/pullrequest/1',
    commentCount: 0,
    openThreadCount: 0,
    build: 'succeeded',
    merge: 'clean',
    vote: 'noVote',
    mergeCommit: null,
    mergedAt: null,
    targetBranch: 'main',
    ...overrides,
  }
}

describe('behindTargets', () => {
  it('names each open PR source branch from its label, against its own target', () => {
    const targets = behindTargets({
      'MDP-1|main|11': tracked(),
      'MDP-1|dev|12': tracked({ targetBranch: 'development' }),
      'MDP-2|x|13': tracked({ targetBranch: 'MDP-2' }),
    })
    expect(targets.map(({ trackingKey, source, target }) => [trackingKey, source, target])).toEqual(
      [
        ['MDP-1|main|11', 'MDP-1', 'main'],
        ['MDP-1|dev|12', 'MDP-1-dev', 'development'],
        ['MDP-2|x|13', 'MDP-2-x', 'MDP-2'],
      ],
    )
    expect(targets[0]).toMatchObject({
      ticketKey: 'MDP-1',
      label: 'main',
      repository: 'Backend-DotNet',
    })
  })

  it('leaves out a merged or abandoned PR, and one whose target was never read', () => {
    expect(
      behindTargets({
        'MDP-1|main|11': tracked({ status: 'completed' }),
        'MDP-1|dev|12': tracked({ status: 'abandoned' }),
        'MDP-1|x|13': tracked({ targetBranch: null }),
      }),
    ).toEqual([])
  })
})

describe('newlyBehind', () => {
  it('reports a PR only when it falls behind, not while it stays behind', () => {
    expect(newlyBehind({}, { a: 3, b: 0 })).toEqual(['a'])
    expect(newlyBehind({ a: 3 }, { a: 5 })).toEqual([])
    expect(newlyBehind({ a: 0 }, { a: 1 })).toEqual(['a'])
  })
})

import { describe, expect, it } from 'vitest'
import type { TrackedPr } from './prTracking.js'
import {
  buildNudgeText,
  buildReviewNudge,
  reviewWaits,
  type ReviewWaitInput,
} from './reviewWait.js'
import { makeTicket } from './testing/ticketFixture.js'

const FRIDAY = '2026-12-18T03:00:00.000Z'

function pr(overrides: Partial<TrackedPr> = {}): TrackedPr {
  return {
    status: 'active',
    repository: 'Backend',
    url: 'https://pr/1',
    commentCount: 0,
    openThreadCount: 0,
    build: 'succeeded',
    merge: 'clean',
    vote: 'noVote',
    mergeCommit: null,
    mergedAt: null,
    targetBranch: null,
    createdAt: FRIDAY,
    ...overrides,
  }
}

function input(overrides: Partial<ReviewWaitInput> = {}): ReviewWaitInput {
  return {
    board: {
      new: {},
      inProgress: { 'MDP-1': makeTicket('MDP-1', { status: 'PR & Code Review' }) },
      done: {},
      dismissed: {},
      seenKeys: [],
    },
    today: '2026-12-22', // a Tuesday
    timeZone: 'Asia/Ho_Chi_Minh',
    holidays: [],
    flow: {
      preWorkStatuses: [],
      reworkStatuses: [],
      readyToTestPath: [],
      developerStatuses: ['In Progress'],
    },
    tracking: { 'MDP-1|main|1': pr(), 'MDP-1|dev|2': pr() },
    repoLabels: { Backend: 'BE' },
    nudges: {},
    ignoredPrs: {},
    ...overrides,
  }
}

function withTicket(overrides: Parameters<typeof makeTicket>[1]): Partial<ReviewWaitInput> {
  return {
    board: { ...input().board, inProgress: { 'MDP-1': makeTicket('MDP-1', overrides) } },
  }
}

describe('reviewWaits', () => {
  it('counts workdays, so a weekend or a holiday does not bring the reminder closer', () => {
    expect(reviewWaits(input())).toMatchObject([{ ticketKey: 'MDP-1', days: 2, due: 'none' }])
    expect(reviewWaits(input({ today: '2026-12-21' }))).toEqual([])
    expect(reviewWaits(input({ holidays: [{ date: '2026-12-21', name: null }] }))).toEqual([])
  })

  it('says nothing while the next move is not the reviewer', () => {
    const tracking = (dev: Partial<TrackedPr>): Partial<ReviewWaitInput> => ({
      tracking: { 'MDP-1|main|1': pr(), 'MDP-1|dev|2': pr(dev) },
    })
    expect(reviewWaits(input(tracking({ merge: 'conflicts' })))).toEqual([])
    expect(reviewWaits(input(tracking({ openThreadCount: 1 })))).toEqual([])
    expect(reviewWaits(input(tracking({ status: 'completed' })))).toEqual([])
    expect(reviewWaits(input(withTicket({ status: 'In Progress' })))).toEqual([])
    expect(reviewWaits(input({ tracking: {} }))).toEqual([])
  })

  it('reminds at once near the due date, even before the PR times are read', () => {
    const due = withTicket({ status: 'PR & Code Review', dueDate: '2026-12-22' })
    const unread = { 'MDP-1|main|1': pr({ createdAt: null }) }
    expect(reviewWaits(input({ ...due, tracking: unread }))).toMatchObject([
      { days: null, due: 'dueSoon' },
    ])
    expect(reviewWaits(input({ tracking: unread }))).toEqual([])
  })

  it('leaves out ignored PRs; one opened later still asks for its review', () => {
    const at = '2026-12-22T01:00:00Z'
    const ignoredPrs = { 'MDP-1|main|1': at, 'MDP-1|dev|2': at }
    expect(reviewWaits(input({ ignoredPrs }))).toEqual([])
    const tracking = { 'MDP-1|main|1': pr(), 'MDP-1|dev|3': pr() }
    expect(reviewWaits(input({ ignoredPrs, tracking }))).toMatchObject([
      { ticketKey: 'MDP-1', prs: [{ branch: 'dev' }] },
    ])
  })

  it('stays quiet after a reminder: two workdays, or the day itself near the due date', () => {
    const nudged = (instant: string): Partial<ReviewWaitInput> => ({ nudges: { 'MDP-1': instant } })
    const due = withTicket({ status: 'PR & Code Review', dueDate: '2026-12-22' })
    expect(reviewWaits(input(nudged('2026-12-21T03:00:00Z')))).toEqual([])
    expect(reviewWaits(input(nudged('2026-12-18T03:00:00Z')))).toHaveLength(1)
    expect(reviewWaits(input({ ...due, ...nudged('2026-12-22T01:00:00Z') }))).toEqual([])
    expect(reviewWaits(input({ ...due, ...nudged('2026-12-21T01:00:00Z') }))).toHaveLength(1)
  })
})

it('the reminder names the PRs, and tags the lead when one is known', () => {
  const [wait] = reviewWaits(input({ tracking: { 'MDP-1|main|1': pr() } }))
  if (wait === undefined) {
    throw new Error('no wait')
  }
  const lead = { mri: '8:orgid:lead', displayName: 'Minh Tran' }
  const tagged = buildReviewNudge(wait, lead, { Backend: 'BE' })
  expect(tagged.html).toContain('data-mention="0"')
  expect(tagged.html).toContain('[BE] main: <a href="https://pr/1">')
  expect(tagged.mentions).toMatchObject([{ mri: '8:orgid:lead' }])
  expect(buildReviewNudge(wait, null, {}).mentions).toEqual([])
  const together = buildNudgeText([wait, { ...wait, ticketKey: 'MDP-2' }], { Backend: 'BE' })
  expect(together.split('\n\n').slice(1)).toEqual([
    'MDP-1\n[BE] main: https://pr/1',
    'MDP-2\n[BE] main: https://pr/1',
  ])
})

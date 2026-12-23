import { expect, it } from 'vitest'
import type { TrackedPr } from './prTracking.js'
import { makeTicket } from './testing/ticketFixture.js'
import { ticketStage, type TicketStage, type TicketStageInput } from './ticketStage.js'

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
    createdAt: '2026-12-18T03:00:00.000Z',
    ...overrides,
  }
}

const MERGED = pr({ status: 'completed', mergedAt: '2026-12-21T03:00:00.000Z' })

function stageOf(
  status: string,
  tracking: TicketStageInput['tracking'] = {},
  overrides: Partial<TicketStageInput> = {},
): TicketStage {
  return ticketStage(makeTicket('MDP-1', { status }), {
    today: '2026-12-22',
    timeZone: 'Asia/Ho_Chi_Minh',
    holidays: [],
    flow: {
      preWorkStatuses: ['In Progress'],
      reworkStatuses: ['In Progress', 'QA Failed'],
      readyToTestPath: ['PR & Code Review', 'Deployed to Dev', 'Ready to Test'],
      developerStatuses: ['In Progress'],
    },
    tracking,
    deploys: {},
    ...overrides,
  })
}

it('walks from code to QC with who it waits for and since when', () => {
  const open = { 'MDP-1|main|1': pr(), 'MDP-1|dev|2': pr() }
  const merged = { 'MDP-1|main|1': pr(), 'MDP-1|dev|2': MERGED }
  expect(stageOf('In Progress')).toEqual({ stage: 'code', waitsFor: 'you', days: null })
  expect(stageOf('PR & Code Review', open)).toEqual({
    stage: 'review',
    waitsFor: 'reviewer',
    days: 2,
  })
  expect(stageOf('PR & Code Review', merged)).toEqual({ stage: 'dev', waitsFor: 'deploy', days: 1 })
  expect(stageOf('Deployed to Dev', merged).stage).toBe('dev')
  expect(stageOf('Ready To Test', merged)).toEqual({ stage: 'qc', waitsFor: 'qc', days: 1 })
})

it('waits for you when a PR is blocked or commented, dev failed, or QC sent it back', () => {
  const blocked = { 'MDP-1|dev|2': pr({ merge: 'conflicts' }) }
  const commented = { 'MDP-1|dev|2': pr({ openThreadCount: 2 }) }
  expect(stageOf('PR & Code Review', blocked).waitsFor).toBe('you')
  expect(stageOf('PR & Code Review', commented).waitsFor).toBe('you')
  const deploys = {
    'MDP-1': { state: 'failed', mergedAt: '2026-12-21T03:00:00Z', failedBuild: null },
  } as const
  expect(stageOf('Deployed to Dev', { 'MDP-1|dev|2': MERGED }, { deploys }).waitsFor).toBe('you')
  expect(stageOf('QA Failed', { 'MDP-1|dev|2': MERGED }).stage).toBe('code')
})

it('reads a status off the configured path from the PRs', () => {
  expect(stageOf('Testing', { 'MDP-1|dev|2': MERGED }).stage).toBe('qc')
  expect(stageOf('Something', { 'MDP-1|dev|2': pr() }).stage).toBe('review')
  expect(stageOf('Something').stage).toBe('code')
})

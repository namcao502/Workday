import { NetworkFailure } from '@workmate/core'
import { beforeEach, describe, expect, it } from 'vitest'
import { boardWith, makeTicket } from '../testing/fakes.js'
import { inProgress, NOW, pr, PrHarness, tracked } from '../testing/prHarness.js'

let h = new PrHarness()

beforeEach(() => {
  h = new PrHarness()
})

describe('PrService.check (ported PrUpdateChecker)', () => {
  it('records only a baseline for a PR seen for the first time', async () => {
    h.board = inProgress('MDP-1')
    h.lookups.set('MDP-1', { prs: [pr('main', 'active', { commentCount: 3 })], complete: true })
    const service = h.createService()

    await service.check()

    expect(h.notices).toEqual([])
    expect(service.state().tracking['MDP-1|main|1']?.commentCount).toBe(3)
  })

  it('reports nothing and keeps no baseline after an incomplete pass', async () => {
    h.board = inProgress('MDP-1')
    h.lookups.set('MDP-1', { prs: [pr('main', 'completed')], complete: false })
    const service = h.createService({
      baselineDone: false,
      tracking: { 'MDP-1|main|1': tracked('active') },
    })

    await service.check()
    expect(service.state().baselineDone).toBe(false)
    h.lookups.set('MDP-1', { prs: [pr('main', 'completed')], complete: true })
    await service.check()

    expect(h.notices).toEqual([])
    expect(service.state().baselineDone).toBe(true)
  })

  it('leaves a work branch on the h.board to its own row', async () => {
    h.board = inProgress('MDP-1', 'MDP-1-phase-2')
    h.lookups.set('MDP-1', {
      prs: [
        pr('main', 'active', { pullRequestId: 10 }),
        pr('fix', 'active', { pullRequestId: 11 }),
        pr('phase-2', 'active', { pullRequestId: 12 }),
        pr('phase-2-dev', 'active', { pullRequestId: 13 }),
      ],
      complete: true,
    })
    h.lookups.set('MDP-1-phase-2', {
      prs: [
        pr('main', 'active', { pullRequestId: 12 }),
        pr('dev', 'active', { pullRequestId: 13 }),
      ],
      complete: true,
    })
    const service = h.createService()

    await service.check()

    expect(Object.keys(service.state().tracking).sort()).toEqual([
      'MDP-1-phase-2|dev|13',
      'MDP-1-phase-2|main|12',
      'MDP-1|fix|11',
      'MDP-1|main|10',
    ])
  })

  it('stops the pass at a network failure and records a failed check', async () => {
    h.board = inProgress('MDP-1', 'MDP-2')
    h.lookups.set('MDP-1', new NetworkFailure('offline'))
    const service = h.createService({ baselineDone: false })

    await service.check()

    expect(h.ado.ticketPrsCalls).toEqual(['MDP-1'])
    expect(service.lastCheck()).toEqual({ at: NOW.toISOString(), ok: false })
    expect(service.state().baselineDone).toBe(false)
  })

  it('skips a ticket that fails otherwise and reads the rest', async () => {
    h.board = inProgress('MDP-1', 'MDP-2')
    h.lookups.set('MDP-1', new Error('boom'))
    h.lookups.set('MDP-2', { prs: [pr('main', 'completed')], complete: true })
    const service = h.createService({ tracking: { 'MDP-2|main|1': tracked('active') } })

    await service.check()

    expect(h.ado.ticketPrsCalls).toEqual(['MDP-1', 'MDP-2'])
    expect(h.notices.map((notice) => notice.event)).toEqual([
      { type: 'prMerged', key: 'MDP-2', branch: 'BE main' },
    ])
  })

  it('skips a done ticket whose PRs all closed', async () => {
    h.board = boardWith({ done: { 'MDP-1': makeTicket('MDP-1'), 'MDP-2': makeTicket('MDP-2') } })
    const service = h.createService({
      tracking: { 'MDP-1|main|1': tracked('completed'), 'MDP-2|main|1': tracked('active') },
    })

    await service.check()

    expect(h.ado.ticketPrsCalls).toEqual(['MDP-2'])
  })
})

describe('PrService notices', () => {
  it('check notifies a merge, new comments and a failed build after the baseline', async () => {
    h.board = inProgress('MDP-1')
    h.lookups.set('MDP-1', {
      prs: [
        pr('main', 'completed'),
        pr('fix', 'active', {
          pullRequestId: 2,
          commentCount: 2,
          build: 'failed',
          targetBranch: 'MDP-9',
        }),
      ],
      complete: true,
    })
    const service = h.createService({
      tracking: { 'MDP-1|main|1': tracked('active'), 'MDP-1|fix|2': tracked('active') },
    })

    await service.check()

    expect(h.notices).toEqual([
      {
        topic: 'pr',
        tone: 'success',
        event: { type: 'prMerged', key: 'MDP-1', branch: 'BE main' },
        target: { kind: 'board', key: 'MDP-1' },
        place: 'board',
      },
      {
        topic: 'pr',
        tone: 'info',
        event: { type: 'prComments', key: 'MDP-1', branch: 'BE fix -> MDP-9', count: 2 },
        target: { kind: 'url', url: 'https://ado.example/pr/fix' },
        place: 'pr-comments:MDP-1',
      },
      {
        topic: 'pr',
        tone: 'error',
        event: { type: 'prBuildFailed', key: 'MDP-1', branch: 'BE fix -> MDP-9' },
        target: { kind: 'url', url: 'https://ado.example/pr/fix' },
        place: 'board',
      },
    ])
    expect(h.saved).toHaveLength(1)
    expect(h.events).toContainEqual({ type: 'work.changed' })
  })

  it('check hands new comments and a new conflict to Claude, the baseline nothing', async () => {
    h.board = inProgress('MDP-1', 'MDP-2')
    h.lookups.set('MDP-1', { prs: [pr('main', 'active', { commentCount: 1 })], complete: true })
    h.lookups.set('MDP-2', { prs: [pr('main', 'active', { merge: 'conflicts' })], complete: true })
    const baseline = h.createService({ baselineDone: false })
    await baseline.check()
    expect(h.autoLines).toEqual([])

    const service = h.createService({
      tracking: { 'MDP-1|main|1': tracked('active'), 'MDP-2|main|1': tracked('active') },
    })
    await service.check()

    expect(h.autoLines).toEqual([
      { ticketKey: 'MDP-1', line: 'pr-comments MDP-1' },
      { ticketKey: 'MDP-2', line: 'pr-refresh MDP-2' },
    ])
  })

  it('check adds comment alerts and markCommentsSeen clears them and reads the notices', async () => {
    h.board = inProgress('MDP-1')
    h.lookups.set('MDP-1', { prs: [pr('main', 'active', { commentCount: 3 })], complete: true })
    const service = h.createService({ tracking: { 'MDP-1|main|1': tracked('active') } })

    await service.check()
    expect(service.state().commentAlerts).toEqual({
      'MDP-1': { count: 3, url: 'https://ado.example/pr/main', at: NOW.toISOString() },
    })
    await service.markCommentsSeen('MDP-1')

    expect(service.state().commentAlerts).toEqual({})
    expect(h.readPlaces).toEqual(['pr-comments:MDP-1'])
  })

  it('markNudged keeps when the reviewer was reminded, for tickets still In progress', async () => {
    h.board = inProgress('MDP-1')
    const service = h.createService({ nudges: { 'MDP-9': '2026-01-01T00:00:00.000Z' } })
    await service.markNudged('MDP-1')
    expect(service.state().nudges).toEqual({ 'MDP-1': NOW.toISOString() })
    await service.clearNudge('MDP-1')
    expect(service.state().nudges).toEqual({})
  })

  it('ignoreOpenPrs remembers the PRs open now, and undo forgets them', async () => {
    const service = h.createService({
      tracking: { 'MDP-1|main|1': tracked('completed'), 'MDP-1|dev|2': tracked('active') },
      ignoredPrs: { 'MDP-9|dev|9': '2026-01-01T00:00:00.000Z' },
    })
    await service.ignoreOpenPrs('MDP-1')
    expect(service.state().ignoredPrs).toEqual({ 'MDP-1|dev|2': NOW.toISOString() })
    await service.unignorePrs('MDP-1')
    expect(service.state().ignoredPrs).toEqual({})
  })

  it('check sends devMerged once every dev PR merged', async () => {
    h.board = boardWith({
      inProgress: { 'MDP-1': makeTicket('MDP-1', { status: 'PR & Code Review' }) },
    })
    const service = h.createService({
      tracking: {
        'MDP-1|dev|1': tracked('active'),
        'MDP-1|dev|2': tracked('active', { repository: 'Frontend' }),
      },
    })
    const backendDev = pr('dev', 'completed')
    const frontendDev = pr('dev', 'active', { pullRequestId: 2, repository: 'Frontend' })
    h.lookups.set('MDP-1', { prs: [backendDev, frontendDev], complete: true })

    await service.check()
    expect(h.notices.filter((notice) => notice.event.type === 'devMerged')).toEqual([])
    h.lookups.set('MDP-1', {
      prs: [backendDev, { ...frontendDev, status: 'completed' }],
      complete: true,
    })
    await service.check()
    await service.check()

    expect(h.notices.filter((notice) => notice.event.type === 'devMerged')).toEqual([
      {
        topic: 'jira',
        tone: 'info',
        event: { type: 'devMerged', key: 'MDP-1' },
        target: { kind: 'board', key: 'MDP-1' },
        place: 'board',
      },
    ])
  })

  it('check does nothing without an Azure DevOps client', async () => {
    h.board = inProgress('MDP-1')
    const service = h.createService({}, null)

    await service.check()

    expect(h.ado.ticketPrsCalls).toEqual([])
    expect(service.lastCheck()).toBeNull()
    expect(h.saved).toEqual([])
  })
})

describe('PrService behind target', () => {
  beforeEach(() => {
    h.board = inProgress('MDP-1', 'MDP-2')
  })

  const OPEN = {
    'MDP-1|main|10': tracked('active', { targetBranch: 'main', url: 'https://ado.example/pr/10' }),
    'MDP-1|dev|11': tracked('active', { targetBranch: 'development' }),
    'MDP-2|main|12': tracked('completed', { targetBranch: 'main' }),
  }

  it('tells once per ticket which open PRs fell behind their target, to run pr-refresh', async () => {
    h.ado.behind = { 'Backend|MDP-1|main': 3, 'Backend|MDP-1-dev|development': 12 }
    const service = h.createService({ tracking: OPEN })

    await service.check()

    expect(h.ado.branchBehindCalls.sort()).toEqual([
      'Backend|MDP-1-dev|development',
      'Backend|MDP-1|main',
    ])
    expect(h.notices).toEqual([
      {
        topic: 'pr',
        tone: 'info',
        event: {
          type: 'prBehind',
          key: 'MDP-1',
          prs: [
            { branch: 'BE main', behind: 3 },
            { branch: 'BE dev', behind: 12 },
          ],
        },
        target: { kind: 'url', url: 'https://ado.example/pr/10' },
        place: 'pr-behind:MDP-1',
      },
    ])
    expect(service.state().behind).toEqual({ 'MDP-1|main|10': 3, 'MDP-1|dev|11': 12 })
  })

  it('asks at most once an hour, and says nothing while a PR stays behind', async () => {
    h.ado.behind = { 'Backend|MDP-1|main': 3 }
    const service = h.createService({ tracking: OPEN })
    await service.check()
    h.notices.length = 0
    h.ado.branchBehindCalls.length = 0

    h.clock = new Date(NOW.getTime() + 30 * 60_000)
    await service.check()
    expect(h.ado.branchBehindCalls).toEqual([])

    h.ado.behind = { 'Backend|MDP-1|main': 5 }
    h.clock = new Date(NOW.getTime() + 61 * 60_000)
    await service.check()
    expect(h.ado.branchBehindCalls).not.toEqual([])
    expect(h.notices).toEqual([])
    expect(service.state().behind['MDP-1|main|10']).toBe(5)
  })

  it('tells again once a refreshed PR falls behind anew', async () => {
    const service = h.createService({ tracking: OPEN, behind: { 'MDP-1|main|10': 0 } })
    h.ado.behind = { 'Backend|MDP-1|main': 2 }

    await service.check()

    expect(h.notices.map((notice) => notice.event.type)).toEqual(['prBehind'])
  })

  it('a failed read keeps the last count and tells nothing', async () => {
    h.ado.branchBehind = () => Promise.reject(new Error('400'))
    const service = h.createService({ tracking: OPEN, behind: { 'MDP-1|main|10': 4 } })

    await service.check()

    expect(h.notices).toEqual([])
    expect(service.state().behind).toEqual({ 'MDP-1|main|10': 4 })
  })
})

describe('PrService with the autopilot', () => {
  beforeEach(() => {
    h.board = inProgress('MDP-1', 'MDP-2')
  })

  const OPEN = {
    'MDP-1|main|10': tracked('active', { targetBranch: 'main' }),
    'MDP-2|main|12': tracked('active', { targetBranch: 'main', merge: 'conflicts' }),
  }

  it('proposes pr-refresh for a ticket newly behind instead of telling it', async () => {
    h.autopilot = new Set(['refreshBehind', 'refreshConflict'])
    h.ado.behind = { 'Backend|MDP-1|main': 3, 'Backend|MDP-2|main': 1 }
    const service = h.createService({ tracking: OPEN })

    await service.check()

    expect(h.notices).toEqual([])
    // MDP-2 has a conflict: that goes to the autopilot as a conflict, not as behind.
    expect(h.proposals).toEqual([{ ticketKey: 'MDP-1', action: 'refreshBehind' }])
  })

  it('still tells a behind PR when the autopilot is off for it', async () => {
    h.autopilot = new Set()
    h.ado.behind = { 'Backend|MDP-1|main': 3 }
    const service = h.createService({ tracking: OPEN })

    await service.check()

    expect(h.notices.map((notice) => notice.event.type)).toEqual(['prBehind'])
    expect(h.proposals).toEqual([])
  })

  it('hands a new conflict to the autopilot, comments still straight to Claude', async () => {
    h.autopilot = new Set(['refreshConflict'])
    h.board = inProgress('MDP-1')
    h.lookups.set('MDP-1', {
      prs: [pr('main', 'active', { commentCount: 1, merge: 'conflicts' })],
      complete: true,
    })
    const service = h.createService({ tracking: { 'MDP-1|main|1': tracked('active') } })

    await service.check()

    expect(h.autoLines).toEqual([{ ticketKey: 'MDP-1', line: 'pr-comments MDP-1' }])
    expect(h.proposals).toEqual([{ ticketKey: 'MDP-1', action: 'refreshConflict' }])
  })

  it('leaves a Done or dismissed ticket alone: no pr-refresh, behind or conflicted', async () => {
    h.autopilot = new Set(['refreshBehind', 'refreshConflict'])
    h.board = boardWith({
      done: { 'MDP-1': makeTicket('MDP-1') },
      dismissed: { 'MDP-2': { ticket: makeTicket('MDP-2'), origin: 'inProgress' } },
    })
    h.ado.behind = { 'Backend|MDP-1|main': 3, 'Backend|MDP-2|main': 1 }
    h.lookups.set('MDP-1', {
      prs: [pr('main', 'active', { pullRequestId: 10, merge: 'conflicts' })],
      complete: true,
    })
    const service = h.createService({ tracking: OPEN })

    await service.check()

    expect(h.ado.branchBehindCalls).toEqual([])
    expect(h.proposals).toEqual([])
    expect(h.notices.map((notice) => notice.event.type)).not.toContain('prBehind')
  })

  it('proposes a fix for a PR build that just failed', async () => {
    h.autopilot = new Set(['fixBuild'])
    h.lookups.set('MDP-1', {
      prs: [pr('main', 'active', { build: 'failed' })],
      complete: true,
    })
    const service = h.createService({ tracking: { 'MDP-1|main|1': tracked('active') } })

    await service.check()

    expect(h.proposals).toEqual([
      { ticketKey: 'MDP-1', action: 'fixBuild', detail: 'https://ado.example/pr/main' },
    ])
  })

  it('proposes a pr-refresh only from the threshold on, and again while it stays behind', async () => {
    h.autopilot = new Set(['refreshBehind'])
    h.minBehind = 20
    h.ado.behind = { 'Backend|MDP-1|main': 5 }
    const service = h.createService({ tracking: OPEN })

    await service.check()
    expect(h.proposals).toEqual([])

    h.ado.behind = { 'Backend|MDP-1|main': 25 }
    h.clock = new Date(NOW.getTime() + 61 * 60_000)
    await service.check()
    h.clock = new Date(NOW.getTime() + 122 * 60_000)
    await service.check()

    expect(h.proposals).toEqual([
      { ticketKey: 'MDP-1', action: 'refreshBehind' },
      { ticketKey: 'MDP-1', action: 'refreshBehind' },
    ])
  })
})

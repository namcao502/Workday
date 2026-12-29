import {
  DEFAULT_AUTOPILOT_CONFIG,
  EMPTY_AUTOPILOT_STATE,
  type AutopilotConfig,
  type AutopilotProposal,
  type AutopilotState,
  type ServerEvent,
} from '@workmate/core'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NoticeInput } from '../notices/noticeService.js'
import { AutopilotService, type AutopilotRunResult } from './autopilotService.js'

const NOW = new Date('2026-12-21T09:00:00Z')
const BEHIND: AutopilotProposal = { ticketKey: 'MDP-1', action: 'refreshBehind' }

class Harness {
  config: AutopilotConfig = DEFAULT_AUTOPILOT_CONFIG
  readonly gone = new Set<string>() // tickets Done or dismissed since
  readonly closedTabs = new Set<string>()
  workTime = true
  clock = NOW
  readonly ran: AutopilotProposal[] = []
  result: AutopilotRunResult = 'handed'
  readonly notices: NoticeInput[] = []
  readonly readPlaces: string[] = []
  readonly saved: AutopilotState[] = []
  readonly events: ServerEvent[] = []

  create(initialState: AutopilotState = EMPTY_AUTOPILOT_STATE): AutopilotService {
    return new AutopilotService({
      initialState,
      save: (state) => {
        this.saved.push(state)
        return Promise.resolve()
      },
      events: { broadcast: (event) => this.events.push(event) },
      notices: {
        add: (input) => {
          this.notices.push(input)
          return Promise.resolve()
        },
        markReadAt: (place) => {
          this.readPlaces.push(place)
          return Promise.resolve()
        },
      },
      now: () => this.clock,
      config: () => this.config,
      isCurrent: (proposal) => !this.gone.has(proposal.ticketKey),
      workTime: () => this.workTime,
      mustAsk: (proposal) => this.closedTabs.has(proposal.ticketKey),
      run: (proposal) => {
        this.ran.push(proposal)
        return Promise.resolve(this.result)
      },
      logError: () => undefined,
    })
  }
}

let h = new Harness()

beforeEach(() => {
  h = new Harness()
})

describe('AutopilotService', () => {
  it('runs an auto action, tells the user and saves the log', async () => {
    const service = h.create()

    await service.propose([BEHIND])

    expect(h.ran).toEqual([BEHIND])
    expect(h.notices).toEqual([
      {
        topic: 'pr',
        tone: 'info',
        event: { type: 'autopilotRan', key: 'MDP-1', action: 'refreshBehind' },
        target: { kind: 'autopilot' },
        place: null,
      },
    ])
    expect(service.view().log.map((entry) => entry.decision)).toEqual(['ran'])
    expect(h.saved).toHaveLength(1)
    expect(h.events).toEqual([{ type: 'autopilot.changed' }])
  })

  it('asks, and approving runs it and reads the ask notice', async () => {
    h.config = { ...DEFAULT_AUTOPILOT_CONFIG, paused: true }
    const service = h.create()

    await service.propose([BEHIND])
    expect(h.ran).toEqual([])
    expect(h.notices[0]).toMatchObject({
      event: { type: 'autopilotAsked', key: 'MDP-1', action: 'refreshBehind' },
      target: { kind: 'autopilot' },
      place: 'autopilot:1',
    })

    expect(await service.approve(1)).toBe(true)
    expect(h.ran).toEqual([BEHIND])
    expect(h.readPlaces).toEqual(['autopilot:1', 'autopilot:asked'])
    expect(service.view().requests).toEqual([])
  })

  it('skip drops the request without running it; an unknown id is false', async () => {
    h.config = { ...DEFAULT_AUTOPILOT_CONFIG, paused: true }
    const service = h.create()
    await service.propose([BEHIND])

    expect(await service.skip(1)).toBe(true)
    expect(await service.skip(1)).toBe(false)
    expect(await service.approve(7)).toBe(false)
    expect(h.ran).toEqual([])
    expect(h.readPlaces).toEqual(['autopilot:1', 'autopilot:asked'])
  })

  it('a later proposal runs what was queued once the hour has room', async () => {
    const service = h.create()
    await service.propose(
      ['MDP-1', 'MDP-2', 'MDP-3', 'MDP-4'].map((ticketKey) => ({ ...BEHIND, ticketKey })),
    )
    expect(h.ran.map((run) => run.ticketKey)).toEqual(['MDP-1', 'MDP-2', 'MDP-3'])

    h.clock = new Date(NOW.getTime() + 61 * 60_000)
    await service.propose([])

    expect(h.ran.map((run) => run.ticketKey)).toEqual(['MDP-1', 'MDP-2', 'MDP-3', 'MDP-4'])
  })

  it('handles only actions that are not off, and saves nothing when nothing changed', async () => {
    h.config = {
      ...DEFAULT_AUTOPILOT_CONFIG,
      modes: { ...DEFAULT_AUTOPILOT_CONFIG.modes, refreshConflict: 'off' },
    }
    const service = h.create()

    expect(service.handles('refreshBehind')).toBe(true)
    expect(service.handles('refreshConflict')).toBe(false)
    await service.propose([{ ticketKey: 'MDP-1', action: 'refreshConflict' }])
    expect(h.saved).toEqual([])
  })

  it('logs how a run ended, and tells a failure', async () => {
    h.result = 'failed'
    const service = h.create()

    await service.propose([BEHIND])

    await vi.waitFor(() => {
      expect(service.view().log.map((entry) => entry.decision)).toEqual(['failed', 'ran'])
    })
    expect(h.notices.map((notice) => notice.event.type)).toEqual([
      'autopilotRan',
      'autopilotFailed',
    ])
  })

  it('a handed action waits for settle', async () => {
    const service = h.create()
    await service.propose([BEHIND])

    await service.settle(BEHIND, 'done')

    expect(service.view().log.map((entry) => entry.decision)).toEqual(['done', 'ran'])
    expect(h.notices.map((notice) => notice.event.type)).toEqual(['autopilotRan'])
  })

  it('the agent off handles nothing and drops the queue at the next check', async () => {
    const service = h.create()
    await service.propose(
      ['MDP-1', 'MDP-2', 'MDP-3', 'MDP-4'].map((ticketKey) => ({ ...BEHIND, ticketKey })),
    )
    h.config = { ...DEFAULT_AUTOPILOT_CONFIG, enabled: false }

    expect(service.handles('refreshBehind')).toBe(false)
    h.clock = new Date(NOW.getTime() + 61 * 60_000)
    await service.propose([])

    expect(h.ran.map((run) => run.ticketKey)).toEqual(['MDP-1', 'MDP-2', 'MDP-3'])
    expect(service.view().requests).toEqual([])
  })

  it('a queued ticket Done since is dropped, not run', async () => {
    const service = h.create()
    await service.propose(
      ['MDP-1', 'MDP-2', 'MDP-3', 'MDP-4'].map((ticketKey) => ({ ...BEHIND, ticketKey })),
    )
    h.gone.add('MDP-4')
    h.clock = new Date(NOW.getTime() + 61 * 60_000)

    await service.propose([])

    expect(h.ran.map((run) => run.ticketKey)).toEqual(['MDP-1', 'MDP-2', 'MDP-3'])
    expect(service.view().log[0]).toMatchObject({ ticketKey: 'MDP-4', decision: 'expired' })
  })

  it('several runs or asks at once make one notice each, not one per item', async () => {
    const service = h.create()
    h.closedTabs.add('MDP-8').add('MDP-9')

    await service.propose(
      ['MDP-1', 'MDP-2', 'MDP-8', 'MDP-9'].map((ticketKey) => ({ ...BEHIND, ticketKey })),
    )

    expect(h.ran.map((run) => run.ticketKey)).toEqual(['MDP-1', 'MDP-2'])
    expect(h.notices.map((notice) => notice.event)).toEqual([
      { type: 'autopilotRanMany', keys: ['MDP-1', 'MDP-2'] },
      { type: 'autopilotAskedMany', keys: ['MDP-8', 'MDP-9'] },
    ])
    await service.skip(1)
    expect(h.readPlaces).toEqual(['autopilot:1'])
    await service.skip(2)
    expect(h.readPlaces).toEqual(['autopilot:1', 'autopilot:2', 'autopilot:asked'])
  })

  it('outside work hours a run waits in the queue', async () => {
    h.workTime = false
    const service = h.create()

    await service.propose([BEHIND])

    expect(h.ran).toEqual([])
    expect(service.view().requests[0]?.status).toBe('queued')
    h.workTime = true
    await service.propose([])
    expect(h.ran).toEqual([BEHIND])
  })
})

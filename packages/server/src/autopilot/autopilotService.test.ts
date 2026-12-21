import {
  DEFAULT_AUTOPILOT_CONFIG,
  EMPTY_AUTOPILOT_STATE,
  type AutopilotConfig,
  type AutopilotProposal,
  type AutopilotState,
  type ServerEvent,
} from '@workday/core'
import { beforeEach, describe, expect, it } from 'vitest'
import type { NoticeInput } from '../notices/noticeService.js'
import { AutopilotService } from './autopilotService.js'

const NOW = new Date('2026-12-21T09:00:00Z')
const BEHIND: AutopilotProposal = { ticketKey: 'MDP-1', action: 'refreshBehind' }

class Harness {
  config: AutopilotConfig = DEFAULT_AUTOPILOT_CONFIG
  clock = NOW
  readonly ran: AutopilotProposal[] = []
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
      run: (proposal) => {
        this.ran.push(proposal)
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
    expect(h.readPlaces).toEqual(['autopilot:1'])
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
    expect(h.readPlaces).toEqual(['autopilot:1'])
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
})

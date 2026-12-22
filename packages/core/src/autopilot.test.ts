import { describe, expect, it } from 'vitest'
import {
  approveAutopilotRequest,
  DEFAULT_AUTOPILOT_CONFIG,
  EMPTY_AUTOPILOT_STATE,
  isWorkTime,
  proposeAutopilotAction,
  recordAutopilotOutcome,
  skipAutopilotRequest,
  tickAutopilot,
  type AutopilotConfig,
  type AutopilotState,
} from './autopilot.js'

const NOW = new Date('2026-12-21T09:00:00Z')
const minutesLater = (minutes: number): Date => new Date(NOW.getTime() + minutes * 60_000)
const BEHIND = { ticketKey: 'MDP-1', action: 'refreshBehind' } as const
const config = (change: Partial<AutopilotConfig> = {}): AutopilotConfig => ({
  ...DEFAULT_AUTOPILOT_CONFIG,
  ...change,
})

describe('proposeAutopilotAction', () => {
  it('runs an auto action at once and logs it', () => {
    const result = proposeAutopilotAction(EMPTY_AUTOPILOT_STATE, BEHIND, config(), NOW)

    expect(result.run).toEqual(BEHIND)
    expect(result.asked).toBeNull()
    expect(result.state.runs).toEqual([NOW.toISOString()])
    expect(result.state.log).toEqual([
      { at: NOW.toISOString(), ticketKey: 'MDP-1', action: 'refreshBehind', decision: 'ran' },
    ])
  })

  it('asks for an ask action, and when paused for an auto one', () => {
    const ask = proposeAutopilotAction(
      EMPTY_AUTOPILOT_STATE,
      BEHIND,
      config({ modes: { ...DEFAULT_AUTOPILOT_CONFIG.modes, refreshBehind: 'ask' } }),
      NOW,
    )
    const paused = proposeAutopilotAction(
      EMPTY_AUTOPILOT_STATE,
      BEHIND,
      config({ paused: true }),
      NOW,
    )

    for (const result of [ask, paused]) {
      expect(result.run).toBeNull()
      expect(result.asked).toEqual({ id: 1, ...BEHIND, at: NOW.toISOString(), status: 'asked' })
      expect(result.state.requests).toEqual([result.asked])
      expect(result.state.log.map((entry) => entry.decision)).toEqual(['asked'])
    }
  })

  it('does nothing for an off action or one already waiting', () => {
    const off = config({ modes: { ...DEFAULT_AUTOPILOT_CONFIG.modes, refreshBehind: 'off' } })
    expect(proposeAutopilotAction(EMPTY_AUTOPILOT_STATE, BEHIND, off, NOW).state).toBe(
      EMPTY_AUTOPILOT_STATE,
    )

    const asked = proposeAutopilotAction(
      EMPTY_AUTOPILOT_STATE,
      BEHIND,
      config({ paused: true }),
      NOW,
    )
    const again = proposeAutopilotAction(asked.state, BEHIND, config({ paused: true }), NOW)
    expect(again.state).toBe(asked.state)
    expect(again.asked).toBeNull()
  })

  it('queues an auto action past the hourly limit', () => {
    let state: AutopilotState = EMPTY_AUTOPILOT_STATE
    for (const key of ['MDP-1', 'MDP-2', 'MDP-3']) {
      state = proposeAutopilotAction(state, { ...BEHIND, ticketKey: key }, config(), NOW).state
    }

    const fourth = proposeAutopilotAction(state, { ...BEHIND, ticketKey: 'MDP-4' }, config(), NOW)

    expect(fourth.run).toBeNull()
    expect(fourth.asked).toBeNull()
    expect(fourth.state.requests).toEqual([
      { id: 1, ...BEHIND, ticketKey: 'MDP-4', at: NOW.toISOString(), status: 'queued' },
    ])
    expect(fourth.state.log[0]?.decision).toBe('queued')
  })
})

describe('approve and skip', () => {
  const asked = proposeAutopilotAction(
    EMPTY_AUTOPILOT_STATE,
    BEHIND,
    config({ paused: true }),
    NOW,
  ).state

  it('approve runs the request without counting it against the limit', () => {
    const result = approveAutopilotRequest(asked, 1, minutesLater(5))

    expect(result.run).toEqual(BEHIND)
    expect(result.state.requests).toEqual([])
    expect(result.state.runs).toEqual([])
    expect(result.state.log[0]?.decision).toBe('approved')
  })

  it('skip drops the request; an unknown id changes nothing', () => {
    const skipped = skipAutopilotRequest(asked, 1, minutesLater(5))

    expect(skipped.requests).toEqual([])
    expect(skipped.log[0]?.decision).toBe('skipped')
    expect(skipAutopilotRequest(asked, 9, NOW)).toBe(asked)
    expect(approveAutopilotRequest(asked, 9, NOW).run).toBeNull()
  })
})

describe('tickAutopilot', () => {
  it('runs queued actions once the hour has room, oldest first', () => {
    let state: AutopilotState = EMPTY_AUTOPILOT_STATE
    for (const key of ['MDP-1', 'MDP-2', 'MDP-3', 'MDP-4', 'MDP-5']) {
      state = proposeAutopilotAction(state, { ...BEHIND, ticketKey: key }, config(), NOW).state
    }

    expect(tickAutopilot(state, config(), minutesLater(30)).runs).toEqual([])
    const later = tickAutopilot(state, config(), minutesLater(61))

    expect(later.runs.map((run) => run.ticketKey)).toEqual(['MDP-4', 'MDP-5'])
    expect(later.state.requests).toEqual([])
    expect(later.state.runs).toHaveLength(2)
  })

  it('expires a request a day old and keeps queued ones while paused', () => {
    const asked = proposeAutopilotAction(
      EMPTY_AUTOPILOT_STATE,
      BEHIND,
      config({ paused: true }),
      NOW,
    )

    const result = tickAutopilot(asked.state, config({ paused: true }), minutesLater(24 * 60 + 1))

    expect(result.state.requests).toEqual([])
    expect(result.state.log[0]?.decision).toBe('expired')
    expect(tickAutopilot(asked.state, config(), minutesLater(10)).state).toBe(asked.state)
  })
})

describe('detail and outcomes', () => {
  it('tells two worktrees of one ticket apart, and keeps the detail through approve', () => {
    const paused = config({ paused: true })
    const be = { ticketKey: 'MDP-1', action: 'pullBranch', detail: 'C:/be' } as const
    const fe = { ...be, detail: 'C:/fe' }
    const first = proposeAutopilotAction(EMPTY_AUTOPILOT_STATE, be, paused, NOW)
    const second = proposeAutopilotAction(first.state, fe, paused, NOW)

    expect(second.state.requests).toHaveLength(2)
    expect(approveAutopilotRequest(second.state, 2, NOW).run).toEqual(fe)
  })

  it('logs how a run ended', () => {
    const state = recordAutopilotOutcome(EMPTY_AUTOPILOT_STATE, BEHIND, 'failed', NOW)

    expect(state.log).toEqual([{ at: NOW.toISOString(), ...BEHIND, decision: 'failed' }])
  })
})

describe('turning things off', () => {
  const queuedFive = (): AutopilotState => {
    let state: AutopilotState = EMPTY_AUTOPILOT_STATE
    for (const key of ['MDP-1', 'MDP-2', 'MDP-3', 'MDP-4', 'MDP-5']) {
      state = proposeAutopilotAction(state, { ...BEHIND, ticketKey: key }, config(), NOW).state
    }
    return state
  }

  it('the agent off proposes nothing and empties the queue', () => {
    const off = config({ enabled: false })
    expect(proposeAutopilotAction(EMPTY_AUTOPILOT_STATE, BEHIND, off, NOW).state).toBe(
      EMPTY_AUTOPILOT_STATE,
    )

    const result = tickAutopilot(queuedFive(), off, minutesLater(61))

    expect(result.runs).toEqual([])
    expect(result.state.requests).toEqual([])
    expect(result.state.log.slice(0, 2).map((entry) => entry.decision)).toEqual([
      'skipped',
      'skipped',
    ])
  })

  it('an action turned off leaves the queue, one asked about may still be answered', () => {
    const asked = proposeAutopilotAction(
      queuedFive(),
      { ...BEHIND, ticketKey: 'MDP-9' },
      config({ paused: true }),
      NOW,
    )
    const off = config({ modes: { ...DEFAULT_AUTOPILOT_CONFIG.modes, refreshBehind: 'off' } })

    const result = tickAutopilot(asked.state, off, minutesLater(61))

    expect(result.runs).toEqual([])
    expect(result.state.requests.map((request) => request.ticketKey)).toEqual(['MDP-9'])
  })

  it('a ticket that moved on since is dropped instead of run', () => {
    const result = tickAutopilot(
      queuedFive(),
      config(),
      minutesLater(61),
      (proposal) => proposal.ticketKey !== 'MDP-4',
    )

    expect(result.runs.map((run) => run.ticketKey)).toEqual(['MDP-5'])
    expect(result.state.log.find((entry) => entry.ticketKey === 'MDP-4')?.decision).toBe('expired')
  })
})

describe('less noise', () => {
  it('refreshes a ticket behind its target once a day at most, a conflict at any time', () => {
    const first = proposeAutopilotAction(EMPTY_AUTOPILOT_STATE, BEHIND, config(), NOW)
    const again = proposeAutopilotAction(first.state, BEHIND, config(), minutesLater(120))
    expect(again.run).toBeNull()
    expect(again.state).toBe(first.state)
    expect(
      proposeAutopilotAction(first.state, BEHIND, config(), minutesLater(24 * 60 + 1)).run,
    ).toEqual(BEHIND)

    const conflict = { ticketKey: 'MDP-1', action: 'refreshConflict' } as const
    const once = proposeAutopilotAction(EMPTY_AUTOPILOT_STATE, conflict, config(), NOW)
    expect(proposeAutopilotAction(once.state, conflict, config(), minutesLater(5)).run).toEqual(
      conflict,
    )
  })

  it('a skipped ask is not asked again the same day', () => {
    const asked = proposeAutopilotAction(
      EMPTY_AUTOPILOT_STATE,
      BEHIND,
      config({ paused: true }),
      NOW,
    )
    const skipped = skipAutopilotRequest(asked.state, 1, minutesLater(1))

    expect(
      proposeAutopilotAction(skipped, BEHIND, config({ paused: true }), minutesLater(60)).asked,
    ).toBeNull()
  })

  it('asks instead of running when the context says so (a closed tab)', () => {
    const result = proposeAutopilotAction(EMPTY_AUTOPILOT_STATE, BEHIND, config(), NOW, {
      workTime: true,
      mustAsk: () => true,
    })

    expect(result.run).toBeNull()
    expect(result.asked?.status).toBe('asked')
  })

  it('outside work hours queues an auto run and holds it until work time', () => {
    const night = { workTime: false, mustAsk: () => false }
    const queued = proposeAutopilotAction(EMPTY_AUTOPILOT_STATE, BEHIND, config(), NOW, night)
    expect(queued.run).toBeNull()
    expect(queued.state.requests[0]?.status).toBe('queued')

    expect(tickAutopilot(queued.state, config(), minutesLater(60), () => true, false).runs).toEqual(
      [],
    )
    expect(tickAutopilot(queued.state, config(), minutesLater(60), () => true, true).runs).toEqual([
      BEHIND,
    ])
    expect(
      proposeAutopilotAction(
        EMPTY_AUTOPILOT_STATE,
        BEHIND,
        config({ workHoursOnly: false }),
        NOW,
        night,
      ).run,
    ).toEqual(BEHIND)
  })

  it('work time is Monday to Friday, 8:00 to before 18:00', () => {
    expect(isWorkTime(1, 8)).toBe(true)
    expect(isWorkTime(5, 17)).toBe(true)
    expect(isWorkTime(5, 18)).toBe(false)
    expect(isWorkTime(3, 7)).toBe(false)
    expect(isWorkTime(6, 10)).toBe(false)
    expect(isWorkTime(0, 10)).toBe(false)
  })
})

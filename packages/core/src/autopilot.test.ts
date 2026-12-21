import { describe, expect, it } from 'vitest'
import {
  approveAutopilotRequest,
  DEFAULT_AUTOPILOT_CONFIG,
  EMPTY_AUTOPILOT_STATE,
  proposeAutopilotAction,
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

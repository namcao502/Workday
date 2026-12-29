import { EMPTY_AUTOPILOT_STATE } from '@workmate/core'
import { describe, expect, it } from 'vitest'
import { parseAutopilotState } from './autopilotStore.js'

describe('parseAutopilotState', () => {
  it('reads a saved state and drops bad entries', () => {
    const request = { id: 4, ticketKey: 'MDP-1', action: 'refreshBehind', at: 'T', status: 'asked' }
    const entry = { ticketKey: 'MDP-1', action: 'refreshBehind', at: 'T', decision: 'asked' }

    expect(
      parseAutopilotState({
        nextId: 2,
        requests: [request, { id: 5, action: 'merge' }],
        log: [entry, { decision: 'nuked' }],
        runs: ['T', 3],
      }),
    ).toEqual({ nextId: 5, requests: [request], log: [entry], runs: ['T'] })
  })

  it('rejects a file that is not an object, and reads an empty one as empty', () => {
    expect(parseAutopilotState([])).toBeNull()
    expect(parseAutopilotState({})).toEqual(EMPTY_AUTOPILOT_STATE)
  })
})

it('keeps the detail of a request and a log entry', () => {
  const request = {
    id: 1,
    ticketKey: 'MDP-1',
    action: 'pushBranch',
    detail: 'C:/wt',
    at: 'T',
    status: 'asked',
  }
  const entry = { ticketKey: 'MDP-1', action: 'fixBuild', detail: 'u', at: 'T', decision: 'done' }

  expect(parseAutopilotState({ requests: [request], log: [entry] })).toMatchObject({
    requests: [request],
    log: [entry],
  })
})

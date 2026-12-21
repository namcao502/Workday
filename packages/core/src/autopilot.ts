// The autopilot ("Agent" in the UI): decides what to do with a git/branch event (run it, ask the user, or nothing) and keeps a log.
// Pure: the server stores the state, runs what comes back and tells the user.

export type AutopilotAction = 'refreshBehind' | 'refreshConflict'
export type AutopilotMode = 'auto' | 'ask' | 'off'

export const AUTOPILOT_ACTIONS: readonly AutopilotAction[] = ['refreshBehind', 'refreshConflict']

export interface AutopilotConfig {
  readonly paused: boolean // every auto action asks instead
  readonly modes: Readonly<Record<AutopilotAction, AutopilotMode>>
  readonly maxAutoPerHour: number
}

export const DEFAULT_AUTOPILOT_CONFIG: AutopilotConfig = {
  paused: false,
  modes: { refreshBehind: 'auto', refreshConflict: 'auto' },
  maxAutoPerHour: 3,
}

export interface AutopilotProposal {
  readonly ticketKey: string
  readonly action: AutopilotAction
}

// asked: waits for the user; queued: an auto action waiting for room in the hourly limit.
export interface AutopilotRequest extends AutopilotProposal {
  readonly id: number
  readonly at: string
  readonly status: 'asked' | 'queued'
}

export type AutopilotDecision = 'ran' | 'asked' | 'queued' | 'approved' | 'skipped' | 'expired'

export interface AutopilotLogEntry extends AutopilotProposal {
  readonly at: string
  readonly decision: AutopilotDecision
}

export interface AutopilotState {
  readonly nextId: number
  readonly requests: readonly AutopilotRequest[]
  readonly log: readonly AutopilotLogEntry[] // newest first
  readonly runs: readonly string[] // when auto actions ran, for the hourly limit
}

export interface AutopilotView {
  readonly requests: readonly AutopilotRequest[]
  readonly log: readonly AutopilotLogEntry[]
}

export const EMPTY_AUTOPILOT_STATE: AutopilotState = { nextId: 1, requests: [], log: [], runs: [] }

export const AUTOPILOT_LOG_CAP = 100
const HOUR_MS = 60 * 60_000
const REQUEST_TTL_MS = 24 * HOUR_MS

function logged(
  state: AutopilotState,
  proposal: AutopilotProposal,
  decision: AutopilotDecision,
  now: Date,
): AutopilotState {
  const { ticketKey, action } = proposal
  const entry: AutopilotLogEntry = { at: now.toISOString(), ticketKey, action, decision }
  return { ...state, log: [entry, ...state.log].slice(0, AUTOPILOT_LOG_CAP) }
}

function runsInLastHour(state: AutopilotState, now: Date): readonly string[] {
  return state.runs.filter((at) => now.getTime() - Date.parse(at) < HOUR_MS)
}

function withRequest(
  state: AutopilotState,
  proposal: AutopilotProposal,
  status: AutopilotRequest['status'],
  now: Date,
): { readonly state: AutopilotState; readonly request: AutopilotRequest } {
  const request: AutopilotRequest = { id: state.nextId, ...proposal, at: now.toISOString(), status }
  const next = { ...state, nextId: state.nextId + 1, requests: [...state.requests, request] }
  return { state: logged(next, proposal, status, now), request }
}

function ran(state: AutopilotState, proposal: AutopilotProposal, now: Date): AutopilotState {
  const runs = [...runsInLastHour(state, now), now.toISOString()]
  return logged({ ...state, runs }, proposal, 'ran', now)
}

export interface ProposeResult {
  readonly state: AutopilotState
  readonly run: AutopilotProposal | null // to run now
  readonly asked: AutopilotRequest | null // to tell the user about
}

// The same ticket and action waiting already: nothing new, it covers this one too.
export function proposeAutopilotAction(
  state: AutopilotState,
  proposal: AutopilotProposal,
  config: AutopilotConfig,
  now: Date,
): ProposeResult {
  const mode = config.modes[proposal.action]
  const waiting = state.requests.some(
    (request) => request.ticketKey === proposal.ticketKey && request.action === proposal.action,
  )
  if (mode === 'off' || waiting) {
    return { state, run: null, asked: null }
  }
  if (mode === 'ask' || config.paused) {
    const added = withRequest(state, proposal, 'asked', now)
    return { state: added.state, run: null, asked: added.request }
  }
  if (runsInLastHour(state, now).length >= config.maxAutoPerHour) {
    return { state: withRequest(state, proposal, 'queued', now).state, run: null, asked: null }
  }
  return { state: ran(state, proposal, now), run: proposal, asked: null }
}

function withoutRequest(state: AutopilotState, id: number): AutopilotState {
  return { ...state, requests: state.requests.filter((request) => request.id !== id) }
}

// An approved request runs at once: the user chose it, so the hourly limit does not apply.
export function approveAutopilotRequest(
  state: AutopilotState,
  id: number,
  now: Date,
): { readonly state: AutopilotState; readonly run: AutopilotProposal | null } {
  const request = state.requests.find((item) => item.id === id)
  if (request === undefined) {
    return { state, run: null }
  }
  const run: AutopilotProposal = { ticketKey: request.ticketKey, action: request.action }
  return { state: logged(withoutRequest(state, id), run, 'approved', now), run }
}

export function skipAutopilotRequest(state: AutopilotState, id: number, now: Date): AutopilotState {
  const request = state.requests.find((item) => item.id === id)
  return request === undefined ? state : logged(withoutRequest(state, id), request, 'skipped', now)
}

// Drops requests a day old, then runs queued actions while the hour has room (none while paused).
export function tickAutopilot(
  state: AutopilotState,
  config: AutopilotConfig,
  now: Date,
): { readonly state: AutopilotState; readonly runs: readonly AutopilotProposal[] } {
  let next = state
  for (const request of state.requests) {
    if (now.getTime() - Date.parse(request.at) >= REQUEST_TTL_MS) {
      next = logged(withoutRequest(next, request.id), request, 'expired', now)
    }
  }
  const runs: AutopilotProposal[] = []
  for (const request of next.requests) {
    if (request.status !== 'queued' || config.paused) {
      continue
    }
    if (runsInLastHour(next, now).length >= config.maxAutoPerHour) {
      break
    }
    const run: AutopilotProposal = { ticketKey: request.ticketKey, action: request.action }
    next = ran(withoutRequest(next, request.id), run, now)
    runs.push(run)
  }
  return { state: next, runs }
}

export function autopilotView(state: AutopilotState): AutopilotView {
  return { requests: state.requests, log: state.log }
}

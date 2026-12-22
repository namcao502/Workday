// The autopilot ("Agent" in the UI): decides what to do with an event (run it, ask the user, or nothing) and keeps a log.
// Pure: the server stores the state, runs what comes back and tells the user.

// refresh*: pr-refresh by the ticket's Claude; pull/pushBranch: git in a worktree; fixBuild: the ticket's Claude reads
// a failed PR build; startTicket: Start (or Fix, for a QC bug) of a new ticket; logDay: queue the day's suggestions.
export type AutopilotAction =
  | 'refreshBehind'
  | 'refreshConflict'
  | 'pullBranch'
  | 'pushBranch'
  | 'fixBuild'
  | 'startTicket'
  | 'logDay'
export type AutopilotMode = 'auto' | 'ask' | 'off'

export const AUTOPILOT_ACTIONS: readonly AutopilotAction[] = [
  'refreshBehind',
  'refreshConflict',
  'pullBranch',
  'pushBranch',
  'fixBuild',
  'startTicket',
  'logDay',
]

export interface AutopilotConfig {
  readonly enabled: boolean // off: nothing is proposed, run or kept in the queue
  readonly paused: boolean // every auto action asks instead
  readonly modes: Readonly<Record<AutopilotAction, AutopilotMode>>
  readonly maxAutoPerHour: number
  readonly minBehind: number // a PR this many commits behind its target or more is worth a pr-refresh
  readonly workHoursOnly: boolean // runs by itself only in work hours; outside them it queues
}

export const DEFAULT_AUTOPILOT_CONFIG: AutopilotConfig = {
  enabled: true,
  paused: false,
  modes: {
    refreshBehind: 'auto',
    refreshConflict: 'auto',
    pullBranch: 'auto',
    pushBranch: 'ask',
    fixBuild: 'ask',
    startTicket: 'ask',
    logDay: 'ask',
  },
  maxAutoPerHour: 3,
  minBehind: 20,
  workHoursOnly: true,
}

// ticketKey is the subject: a ticket, or for logDay the date. detail says which one when a ticket has several
// (the worktree for pull/push, the PR for fixBuild, the ticket keys for logDay).
export interface AutopilotProposal {
  readonly ticketKey: string
  readonly action: AutopilotAction
  readonly detail?: string
}

// asked: waits for the user; queued: an auto action waiting for room in the hourly limit.
export interface AutopilotRequest extends AutopilotProposal {
  readonly id: number
  readonly at: string
  readonly status: 'asked' | 'queued'
}

// done / failed: how an action that ran (by itself or approved) ended.
export type AutopilotDecision =
  'ran' | 'asked' | 'queued' | 'approved' | 'skipped' | 'expired' | 'done' | 'failed'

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
// Mon-Fri, from 8:00 to before 18:00, in the configured time zone.
export const WORK_HOURS = { start: 8, end: 18 } as const
const WEEKEND: ReadonlySet<number> = new Set([0, 6])

export function isWorkTime(weekday: number, hour: number): boolean {
  return !WEEKEND.has(weekday) && hour >= WORK_HOURS.start && hour < WORK_HOURS.end
}
const HOUR_MS = 60 * 60_000
const REQUEST_TTL_MS = 24 * HOUR_MS

// Only the proposal's own fields, so a request's id, time and status do not leak into a run or a log entry.
export function proposalOf(item: AutopilotProposal): AutopilotProposal {
  const { ticketKey, action, detail } = item
  return detail === undefined ? { ticketKey, action } : { ticketKey, action, detail }
}

function sameProposal(a: AutopilotProposal, b: AutopilotProposal): boolean {
  return a.ticketKey === b.ticketKey && a.action === b.action && a.detail === b.detail
}

function logged(
  state: AutopilotState,
  proposal: AutopilotProposal,
  decision: AutopilotDecision,
  now: Date,
): AutopilotState {
  const entry: AutopilotLogEntry = { at: now.toISOString(), ...proposalOf(proposal), decision }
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
  const request: AutopilotRequest = {
    id: state.nextId,
    ...proposalOf(proposal),
    at: now.toISOString(),
    status,
  }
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
// The same ticket and action once a day at most: the target keeps moving, a PR it left behind again can wait.
const COOLDOWN_MS: Partial<Readonly<Record<AutopilotAction, number>>> = {
  refreshBehind: 24 * HOUR_MS,
}

function coolingDown(state: AutopilotState, proposal: AutopilotProposal, now: Date): boolean {
  const cooldown = COOLDOWN_MS[proposal.action]
  return (
    cooldown !== undefined &&
    state.log.some(
      (entry) =>
        entry.ticketKey === proposal.ticketKey &&
        entry.action === proposal.action &&
        now.getTime() - Date.parse(entry.at) < cooldown,
    )
  )
}

// What the moment allows besides the config: work time (false queues an auto run), and whether this proposal
// must be asked even when auto (its ticket's tab is closed, so running it would open a worktree).
export interface ProposeContext {
  readonly workTime: boolean
  readonly mustAsk: (proposal: AutopilotProposal) => boolean
}

const ANY_TIME: ProposeContext = { workTime: true, mustAsk: () => false }

export function proposeAutopilotAction(
  state: AutopilotState,
  proposal: AutopilotProposal,
  config: AutopilotConfig,
  now: Date,
  context: ProposeContext = ANY_TIME,
): ProposeResult {
  const mode = config.modes[proposal.action]
  const waiting = state.requests.some((request) => sameProposal(request, proposal))
  if (!config.enabled || mode === 'off' || waiting || coolingDown(state, proposal, now)) {
    return { state, run: null, asked: null }
  }
  if (mode === 'ask' || config.paused || context.mustAsk(proposal)) {
    const added = withRequest(state, proposal, 'asked', now)
    return { state: added.state, run: null, asked: added.request }
  }
  const offHours = config.workHoursOnly && !context.workTime
  if (offHours || runsInLastHour(state, now).length >= config.maxAutoPerHour) {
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
  const run = proposalOf(request)
  return { state: logged(withoutRequest(state, id), run, 'approved', now), run }
}

export function skipAutopilotRequest(state: AutopilotState, id: number, now: Date): AutopilotState {
  const request = state.requests.find((item) => item.id === id)
  return request === undefined ? state : logged(withoutRequest(state, id), request, 'skipped', now)
}

// Why a waiting request goes without running: too old or its ticket moved on (expired), or the user turned the
// agent or that action off since (skipped).
function dropReason(
  request: AutopilotRequest,
  config: AutopilotConfig,
  now: Date,
  isCurrent: (proposal: AutopilotProposal) => boolean,
): AutopilotDecision | null {
  if (now.getTime() - Date.parse(request.at) >= REQUEST_TTL_MS || !isCurrent(request)) {
    return 'expired'
  }
  const off = !config.enabled || config.modes[request.action] === 'off'
  return request.status === 'queued' && off ? 'skipped' : null
}

// Drops what no longer applies, then runs queued actions while the hour has room (none while paused).
// isCurrent: whether the subject still calls for it (a ticket Done or dismissed since does not).
export function tickAutopilot(
  state: AutopilotState,
  config: AutopilotConfig,
  now: Date,
  isCurrent: (proposal: AutopilotProposal) => boolean = () => true,
  workTime = true,
): { readonly state: AutopilotState; readonly runs: readonly AutopilotProposal[] } {
  let next = state
  for (const request of state.requests) {
    const reason = dropReason(request, config, now, isCurrent)
    if (reason !== null) {
      next = logged(withoutRequest(next, request.id), request, reason, now)
    }
  }
  const runs: AutopilotProposal[] = []
  for (const request of next.requests) {
    if (request.status !== 'queued' || config.paused || (config.workHoursOnly && !workTime)) {
      continue
    }
    if (runsInLastHour(next, now).length >= config.maxAutoPerHour) {
      break
    }
    const run = proposalOf(request)
    next = ran(withoutRequest(next, request.id), run, now)
    runs.push(run)
  }
  return { state: next, runs }
}

// How a run ended, once known: at once for git and Start, after the turn for what the ticket's Claude does.
export function recordAutopilotOutcome(
  state: AutopilotState,
  proposal: AutopilotProposal,
  outcome: 'done' | 'failed',
  now: Date,
): AutopilotState {
  return logged(state, proposal, outcome, now)
}

export function autopilotView(state: AutopilotState): AutopilotView {
  return { requests: state.requests, log: state.log }
}

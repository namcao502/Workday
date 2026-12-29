import { join } from 'node:path'
import {
  AUTOPILOT_ACTIONS,
  AUTOPILOT_LOG_CAP,
  EMPTY_AUTOPILOT_STATE,
  type AutopilotAction,
  type AutopilotDecision,
  type AutopilotLogEntry,
  type AutopilotRequest,
  type AutopilotState,
} from '@workmate/core'
import { isRecord, readJson, writeJsonAtomic } from '../jsonFile.js'

const AUTOPILOT_FILE = 'autopilot.json'
const ACTIONS: ReadonlySet<unknown> = new Set(AUTOPILOT_ACTIONS)
const STATUSES: ReadonlySet<unknown> = new Set(['asked', 'queued'])
const DECISIONS: ReadonlySet<unknown> = new Set([
  'ran',
  'asked',
  'queued',
  'approved',
  'skipped',
  'expired',
  'done',
  'failed',
])

function isAction(value: unknown): value is AutopilotAction {
  return ACTIONS.has(value)
}

function isDecision(value: unknown): value is AutopilotDecision {
  return DECISIONS.has(value)
}

function isStatus(value: unknown): value is AutopilotRequest['status'] {
  return STATUSES.has(value)
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value !== ''
}

// An entry saved before details existed has none.
function detailOf(raw: Readonly<Record<string, unknown>>): { readonly detail?: string } {
  return isText(raw['detail']) ? { detail: raw['detail'] } : {}
}

function parseRequest(raw: unknown): AutopilotRequest | null {
  if (!isRecord(raw)) {
    return null
  }
  const { id, ticketKey, action, at, status } = raw
  if (typeof id !== 'number' || !isText(ticketKey) || !isAction(action) || !isText(at)) {
    return null
  }
  return isStatus(status) ? { id, ticketKey, action, ...detailOf(raw), at, status } : null
}

function parseLogEntry(raw: unknown): AutopilotLogEntry | null {
  if (!isRecord(raw)) {
    return null
  }
  const { ticketKey, action, at, decision } = raw
  if (!isText(ticketKey) || !isAction(action) || !isText(at) || !isDecision(decision)) {
    return null
  }
  return { ticketKey, action, ...detailOf(raw), at, decision }
}

function listOf<T>(raw: unknown, parse: (item: unknown) => T | null): readonly T[] {
  return Array.isArray(raw) ? raw.map(parse).filter((item): item is T => item !== null) : []
}

// A bad entry is dropped, not the whole file: the log is a record, not something to act on.
export function parseAutopilotState(raw: unknown): AutopilotState | null {
  if (!isRecord(raw)) {
    return null
  }
  const requests = listOf(raw['requests'], parseRequest)
  const highestId = requests.reduce((max, request) => Math.max(max, request.id), 0)
  const nextId = typeof raw['nextId'] === 'number' ? raw['nextId'] : 1
  return {
    nextId: Math.max(nextId, highestId + 1),
    requests,
    log: listOf(raw['log'], parseLogEntry).slice(0, AUTOPILOT_LOG_CAP),
    runs: listOf(raw['runs'], (item) => (isText(item) ? item : null)),
  }
}

export function loadAutopilotState(dataDir: string): AutopilotState {
  return readJson(join(dataDir, AUTOPILOT_FILE), parseAutopilotState, EMPTY_AUTOPILOT_STATE)
}

export async function saveAutopilotState(dataDir: string, state: AutopilotState): Promise<void> {
  await writeJsonAtomic(join(dataDir, AUTOPILOT_FILE), state)
}

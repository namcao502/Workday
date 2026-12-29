import { join } from 'node:path'
import {
  isAgentEffort,
  isTerminalName,
  isTicketKey,
  MAX_RECENT_FOLDERS,
  type AgentEffort,
  type WorkspaceTab,
} from '@workmate/core'
import { isRecord, readJson, writeJsonAtomic } from '../jsonFile.js'
import { isGuid } from './launchEnvironment.js'

export interface WorkspaceState {
  readonly tabs: readonly WorkspaceTab[]
  readonly sessionIds: Readonly<Record<string, string>> // "<session>|<cwd>" -> claude session id
  readonly recentFolders: readonly string[]
  readonly closedFolderSessions: Readonly<Record<string, string>> // cwd -> main chat of a closed folder tab
  readonly efforts: Readonly<Record<string, AgentEffort>> // session -> the effort picked for it
  readonly names: Readonly<Record<string, string>> // session -> the name the user gave it
}

export const EMPTY_WORKSPACE: WorkspaceState = {
  tabs: [],
  sessionIds: {},
  recentFolders: [],
  closedFolderSessions: {},
  efforts: {},
  names: {},
}
export { MAX_RECENT_FOLDERS }
const WORKSPACE_FILE = 'workspace.json'
const EXTRA_SESSION_SUFFIX = /^~\d+$/

function isSessionOf(tabId: string, name: string): boolean {
  return (
    name === tabId ||
    (name.startsWith(tabId) && EXTRA_SESSION_SUFFIX.test(name.slice(tabId.length)))
  )
}

// A tab id names files and URLs, so anything but a ticket key or "claudeN" is dropped.
function parseTab(raw: unknown): WorkspaceTab | null {
  if (!isRecord(raw) || typeof raw['id'] !== 'string' || !Array.isArray(raw['sessions'])) {
    return null
  }
  const id = raw['id']
  const kind = isTicketKey(id) ? 'ticket' : isTerminalName(id) ? 'terminal' : null
  const folder = raw['folder'] ?? null
  if (kind === null || (folder !== null && typeof folder !== 'string')) {
    return null
  }
  const extras = raw['sessions'].filter(
    (name: unknown): name is string =>
      typeof name === 'string' && name !== id && isSessionOf(id, name),
  )
  return {
    id,
    kind,
    folder: kind === 'ticket' ? null : folder,
    sessions: [id, ...new Set(extras)],
  }
}

// Keeps the entries whose key passes and whose value is a session id.
function guidRecord(raw: unknown, isKey: (key: string) => boolean): Record<string, string> {
  const record = isRecord(raw) ? raw : {}
  return Object.fromEntries(
    Object.entries(record).filter(
      (entry): entry is [string, string] =>
        isKey(entry[0]) && typeof entry[1] === 'string' && isGuid(entry[1]),
    ),
  )
}

export function parseWorkspaceFile(raw: unknown): WorkspaceState | null {
  if (!isRecord(raw)) {
    return null
  }
  const rawTabs = Array.isArray(raw['tabs']) ? raw['tabs'] : []
  const tabs = rawTabs
    .map(parseTab)
    .filter((tab): tab is WorkspaceTab => tab !== null)
    .filter((tab, index, all) => all.findIndex((other) => other.id === tab.id) === index)
  const sessionIds = guidRecord(raw['sessionIds'], (key) => key.includes('|'))
  const closedFolderSessions = guidRecord(raw['closedFolderSessions'], (key) => key !== '')
  const rawRecent = Array.isArray(raw['recentFolders']) ? raw['recentFolders'] : []
  const recentFolders = rawRecent
    .filter((folder: unknown): folder is string => typeof folder === 'string' && folder !== '')
    .slice(0, MAX_RECENT_FOLDERS)
  const rawEfforts = isRecord(raw['efforts']) ? raw['efforts'] : {}
  const efforts = Object.fromEntries(
    Object.entries(rawEfforts).filter((entry): entry is [string, AgentEffort] =>
      isAgentEffort(entry[1]),
    ),
  )
  const rawNames = isRecord(raw['names']) ? raw['names'] : {}
  const names = Object.fromEntries(
    Object.entries(rawNames).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== '',
    ),
  )
  return { tabs, sessionIds, recentFolders, closedFolderSessions, efforts, names }
}

export function loadWorkspace(dataDir: string): WorkspaceState {
  return readJson(join(dataDir, WORKSPACE_FILE), parseWorkspaceFile, EMPTY_WORKSPACE)
}

export async function saveWorkspace(dataDir: string, state: WorkspaceState): Promise<void> {
  await writeJsonAtomic(join(dataDir, WORKSPACE_FILE), state)
}

import { statSync } from 'node:fs'
import {
  parseTranscript,
  transcriptUsage,
  type ChatMessage,
  type ChatView,
  type TranscriptUsage,
} from '@workmate/core'
import { readTranscriptLines } from './transcriptReader.js'

export const CHAT_PAGE_SIZE = 150

const EMPTY: ChatView = {
  messages: [],
  hasMore: false,
  working: false,
  background: [],
  stopHooks: 0,
  updatingTo: null,
  requests: [],
  running: false,
  mode: 'default',
  model: null,
  contextTokens: null,
  branch: null,
  added: 0,
  removed: 0,
  ahead: null,
  behind: null,
  usage: null,
  catalog: null,
  effort: null,
  waiting: [],
}

// The page counts prompts and replies only: a busy turn's tool rows must not push earlier prompts off it.
function pageStart(messages: readonly ChatMessage[]): number {
  let start = messages.length
  let shown = 0
  while (start > 0 && (shown < CHAT_PAGE_SIZE || messages[start - 1]?.role === 'tool')) {
    start -= 1
    if (messages[start]?.role !== 'tool') {
      shown += 1
    }
  }
  return start
}

interface ParsedTranscript {
  readonly size: number
  readonly modifiedMs: number
  readonly cwd: string | null
  readonly messages: readonly ChatMessage[]
  readonly usage: TranscriptUsage
}

// Parsing a multi-megabyte transcript costs hundreds of ms, and every client refetch asks again: an unchanged file
// (same size and time) is parsed once. Only the latest few sessions are kept.
const MAX_CACHED = 8
const parsedByPath = new Map<string, ParsedTranscript>()

function parseCached(path: string, cwd: string | null): ParsedTranscript {
  const { size, mtimeMs } = statSync(path)
  const cached = parsedByPath.get(path)
  if (
    cached !== undefined &&
    cached.size === size &&
    cached.modifiedMs === mtimeMs &&
    cached.cwd === cwd
  ) {
    return cached
  }
  const { lines, offsets } = readTranscriptLines(path)
  const parsed: ParsedTranscript = {
    size,
    modifiedMs: mtimeMs,
    cwd,
    messages: parseTranscript(lines, offsets, cwd),
    usage: transcriptUsage(lines),
  }
  parsedByPath.delete(path)
  parsedByPath.set(path, parsed)
  for (const oldest of [...parsedByPath.keys()].slice(
    0,
    Math.max(0, parsedByPath.size - MAX_CACHED),
  )) {
    parsedByPath.delete(oldest)
  }
  return parsed
}

// A null or unreadable path is an empty chat; the caller has already checked the path is accepted.
// cutAt: a prompt taken back, hidden with all that followed until the next prompt replaces it.
export function readChat(
  path: string | null,
  cwd: string | null,
  working: boolean,
  cutAt: string | null = null,
): ChatView {
  if (path === null) {
    return { ...EMPTY, working }
  }
  let parsed: readonly ChatMessage[]
  let usage: TranscriptUsage
  try {
    const read = parseCached(path, cwd)
    parsed = read.messages
    usage = read.usage
  } catch {
    return { ...EMPTY, working }
  }
  const cutIndex = cutAt === null ? -1 : parsed.findIndex((message) => message.uuid === cutAt)
  const kept = cutIndex === -1 ? parsed : parsed.slice(0, cutIndex)
  // A step left without a result was stopped: nothing runs once the turn is over.
  const messages = working
    ? kept
    : kept.map((message) => (message.status === 'running' ? { ...message, status: null } : message))
  const start = pageStart(messages)
  return {
    ...EMPTY,
    messages: messages.slice(start),
    hasMore: start !== 0,
    working,
    model: usage.model,
    contextTokens: cutIndex === -1 ? usage.contextTokens : null,
  }
}

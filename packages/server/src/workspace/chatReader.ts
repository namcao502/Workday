import { statSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { basename } from 'node:path'
import {
  parseTranscript,
  transcriptUsage,
  type ChatMessage,
  type ChatPage,
  type ChatView,
  type TranscriptUsage,
} from '@workmate/core'
import {
  MAX_WHOLE_FILE_BYTES,
  readTranscriptLines,
  readTranscriptRange,
  TAIL_BYTES,
} from './transcriptReader.js'

export const CHAT_PAGE_SIZE = 150
const MIN_EARLIER_ROWS = 60

const EMPTY: ChatView = {
  transcript: null,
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

// The byte offset of the transcript line a row comes from; a page never splits one, as a prompt with its images.
function lineOf(message: ChatMessage | undefined): number | null {
  return message === undefined ? null : Math.floor(message.id / 100)
}

// The page counts prompts and replies only: a busy turn's tool rows must not push earlier prompts off it.
function pageStart(messages: readonly ChatMessage[]): number {
  let start = messages.length
  let shown = 0
  while (
    start > 0 &&
    (shown < CHAT_PAGE_SIZE ||
      messages[start - 1]?.role === 'tool' ||
      lineOf(messages[start - 1]) === lineOf(messages[start]))
  ) {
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
  readonly isCut: boolean // only the end of a big file was read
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
    isCut: size > MAX_WHOLE_FILE_BYTES,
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

function settled(messages: readonly ChatMessage[]): readonly ChatMessage[] {
  return messages.map((message) =>
    message.status === 'running' ? { ...message, status: null } : message,
  )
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
  let isCut: boolean
  try {
    const read = parseCached(path, cwd)
    parsed = read.messages
    usage = read.usage
    isCut = read.isCut
  } catch {
    return { ...EMPTY, working }
  }
  const cutIndex = cutAt === null ? -1 : parsed.findIndex((message) => message.uuid === cutAt)
  const kept = cutIndex === -1 ? parsed : parsed.slice(0, cutIndex)
  // A step left without a result was stopped: nothing runs once the turn is over.
  const messages = working ? kept : settled(kept)
  const start = pageStart(messages)
  return {
    ...EMPTY,
    transcript: basename(path),
    messages: messages.slice(start),
    hasMore: start !== 0 || isCut,
    working,
    model: usage.model,
    contextTokens: cutIndex === -1 ? usage.contextTokens : null,
  }
}

// The page that ends just before the message with this id. A big file is read backwards a stretch at a time, until
// there is enough to show: images and long outputs can leave a stretch with a few rows.
export async function readEarlierChat(
  path: string,
  cwd: string | null,
  before: number,
): Promise<ChatPage> {
  const page = (messages: readonly ChatMessage[], isCut: boolean): ChatPage => {
    const start = pageStart(messages)
    return {
      transcript: basename(path),
      messages: settled(messages.slice(start)),
      hasMore: start !== 0 || isCut,
    }
  }
  const { size } = await stat(path)
  if (size <= MAX_WHOLE_FILE_BYTES) {
    return page(
      parseCached(path, cwd).messages.filter((message) => message.id < before),
      false,
    )
  }
  let end = Math.min(size, Math.floor(before / 100))
  let length = TAIL_BYTES
  let messages: readonly ChatMessage[] = []
  for (;;) {
    const start = Math.max(0, end - length)
    const { lines, offsets } = await readTranscriptRange(path, start, end)
    messages = [...parseTranscript(lines, offsets, cwd), ...messages]
    if (messages.length >= MIN_EARLIER_ROWS || start === 0) {
      return page(messages, start !== 0)
    }
    const firstLine = offsets[0]
    // No whole line in the stretch: one line is longer than it.
    length = firstLine === undefined ? length * 2 : TAIL_BYTES
    end = firstLine ?? end
  }
}

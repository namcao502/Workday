import { parseTranscript } from './transcriptChat.js'

// One earlier chat of a folder, offered by /resume.
export interface PastChat {
  readonly id: string // the Claude session id
  readonly title: string | null // null: no prompt was ever sent
  readonly modifiedAt: string // ISO time of the transcript's last write
  readonly current: boolean // the chat this session shows now
}

const MAX_TITLE_LENGTH = 80
const ELLIPSIS = '...'
const CLEAR_COMMAND = '/clear' // a chat begun by it opens with it, which names nothing

// The title a line of the given type sets: 'custom-title' is the user's /rename, 'ai-title' Claude's own.
function titleOf(line: string, type: string, field: string): string | null {
  if (!line.includes(`"${type}"`)) {
    return null
  }
  try {
    const parsed: unknown = JSON.parse(line)
    if (typeof parsed !== 'object' || parsed === null) {
      return null
    }
    const record = parsed as Record<string, unknown>
    const value = record[field]
    return record['type'] === type && typeof value === 'string' && value.trim() !== ''
      ? oneLine(value)
      : null
  } catch {
    return null
  }
}

function oneLine(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > MAX_TITLE_LENGTH
    ? `${flat.slice(0, MAX_TITLE_LENGTH - ELLIPSIS.length)}${ELLIPSIS}`
    : flat
}

// The last /rename title in the file, else Claude's own, else the first prompt that asks something; head and tail are the file's first and last lines.
export function pastChatTitle(
  headLines: readonly string[],
  tailLines: readonly string[],
): string | null {
  const lines = [...headLines, ...tailLines]
  const lastOf = (type: string, field: string): string | undefined =>
    lines
      .map((line) => titleOf(line, type, field))
      .filter((title) => title !== null)
      .at(-1)
  const title = lastOf('custom-title', 'customTitle') ?? lastOf('ai-title', 'aiTitle')
  if (title !== undefined) {
    return title
  }
  const offsets = headLines.map((_, index) => index)
  const first = parseTranscript(headLines, offsets, null).find(
    (message) =>
      message.role === 'user' &&
      message.text !== null &&
      message.text.trim() !== '' &&
      message.text.trim() !== CLEAR_COMMAND,
  )
  return first?.text === undefined || first.text === null ? null : oneLine(first.text)
}

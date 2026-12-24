// Where to cut a chat so a prompt can be edited and asked again, as if it had never been sent.
interface Entry {
  readonly type: string | null
  readonly parent: string | null
}

export interface ChatCut {
  readonly keepTo: string | null // the last transcript line kept; null: nothing was said before, so a new chat
}

function text(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

// Null when it cannot be cut there: the prompt is gone, was sent mid-turn, or the chat was compacted after it (Claude
// no longer holds what came before).
export function chatCutPoint(lines: readonly string[], promptId: string): ChatCut | null {
  const entries = new Map<string, Entry>()
  let prompt: Entry | null = null
  for (const line of lines) {
    let parsed: unknown
    try {
      parsed = JSON.parse(line)
    } catch {
      continue // the last line may be half written
    }
    if (typeof parsed !== 'object' || parsed === null) {
      continue
    }
    const root = parsed as Readonly<Record<string, unknown>>
    if (prompt !== null && root['subtype'] === 'compact_boundary') {
      return null
    }
    const uuid = text(root['uuid'])
    if (uuid === null) {
      continue
    }
    const entry: Entry = { type: text(root['type']), parent: text(root['parentUuid']) }
    entries.set(uuid, entry)
    if (uuid === promptId) {
      prompt = entry
    }
  }
  if (prompt?.type !== 'user') {
    return null
  }
  let at = prompt.parent
  while (at !== null) {
    const entry = entries.get(at)
    // A parent outside the part that was read still has its conversation before it.
    if (entry === undefined || entry.type === 'user' || entry.type === 'assistant') {
      return { keepTo: prompt.parent }
    }
    at = entry.parent
  }
  return { keepTo: null }
}

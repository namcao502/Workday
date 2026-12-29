import type { ChatMessage, ChatTodo, ToolEdit } from '@workmate/core'
import { INTERRUPT_MARKER, isAnalysisPrompt, isCompactSummary } from './chatMarkers.js'

// One request of the user and everything Claude did for it, up to the next request.
export interface ChatTask {
  readonly kind: 'task'
  readonly id: number
  readonly prompt: readonly ChatMessage[] // the rows of one sent prompt: its pasted images, then its text
  readonly replies: readonly ChatMessage[]
}

// Rows no request of the user stands above: a cut-off start of the transcript, an automatic Teams analysis.
export interface LooseRows {
  readonly kind: 'rows'
  readonly id: number
  readonly messages: readonly ChatMessage[]
}

export type ChatItem = ChatTask | LooseRows

// A message id is its transcript line * 100 + the block in it, so one prompt's rows share the line.
function samePrompt(left: ChatMessage, right: ChatMessage): boolean {
  return Math.floor(left.id / 100) === Math.floor(right.id / 100)
}

export function chatItems(messages: readonly ChatMessage[]): readonly ChatItem[] {
  const items: ChatItem[] = []
  const add = (message: ChatMessage): void => {
    const last = items.at(-1)
    if (last === undefined) {
      items.push({ kind: 'rows', id: message.id, messages: [message] })
    } else if (last.kind === 'rows') {
      items[items.length - 1] = { ...last, messages: [...last.messages, message] }
    } else {
      items[items.length - 1] = { ...last, replies: [...last.replies, message] }
    }
  }
  for (const message of messages) {
    const last = items.at(-1)
    if (message.role !== 'user' || isCompactSummary(message)) {
      // After a compaction Claude goes on with the same request, so its summary starts nothing.
      add(message)
    } else if (isAnalysisPrompt(message)) {
      if (last?.kind === 'rows') {
        add(message)
      } else {
        items.push({ kind: 'rows', id: message.id, messages: [message] })
      }
    } else {
      const first = last?.kind === 'task' ? last.prompt[0] : undefined
      if (
        last?.kind === 'task' &&
        last.replies.length === 0 &&
        first !== undefined &&
        samePrompt(first, message)
      ) {
        items[items.length - 1] = { ...last, prompt: [...last.prompt, message] }
      } else {
        items.push({ kind: 'task', id: message.id, prompt: [message], replies: [] })
      }
    }
  }
  return items
}

export interface TaskParts {
  readonly work: readonly ChatMessage[] // folded: the steps, and what Claude said between them
  readonly shown: readonly ChatMessage[] // the answer, and the error that stopped the work
}

// The step a finished background task leaves: Claude had ended its reply before it, and answers again after.
function isTaskNotification(message: ChatMessage): boolean {
  return (
    message.role === 'tool' &&
    message.toolName === 'Agent' &&
    message.status === null &&
    message.output === null &&
    !message.isError
  )
}

export function taskParts(replies: readonly ChatMessage[]): TaskParts {
  const hasSteps = replies.some((message) => message.role === 'tool')
  const shown = new Set<ChatMessage>()
  let trailing = true // no step yet between here and the end of a reply
  let wentOn = false // Claude did or said something after this row
  for (const message of replies.toReversed()) {
    if (message.role === 'tool') {
      trailing = isTaskNotification(message)
      wentOn ||= !trailing
    } else if (message.role === 'notice' && message.isError) {
      // An error Claude got past is a step like any other.
      if (!wentOn) {
        shown.add(message)
      }
    } else {
      if (trailing && (!hasSteps || !isCompactSummary(message))) {
        shown.add(message)
      }
      wentOn ||= message.role === 'assistant'
    }
  }
  // What Claude said last stays in view while it goes on working, or when it stopped before an answer.
  const said = replies.findLast((message) => message.role === 'assistant')
  if (said !== undefined) {
    shown.add(said)
  }
  return {
    work: replies.filter((message) => !shown.has(message)),
    shown: replies.filter((message) => shown.has(message)),
  }
}

export interface ChangedFile {
  readonly path: string
  readonly name: string
  readonly edits: readonly ToolEdit[]
  readonly added: number | null // null: a count is missing (an edit still running, an older server)
  readonly removed: number | null
}

function plus(left: number | null, right: number | null | undefined): number | null {
  return left === null || right === null || right === undefined ? null : left + right
}

// The files changed with Edit and Write, in the order first touched. What a command changed is not known here.
export function changedFiles(messages: readonly ChatMessage[]): readonly ChangedFile[] {
  const files = new Map<string, ChangedFile>()
  for (const { edit, toolDetail: path, isError } of messages) {
    if (edit === null || path === null || isError) {
      continue
    }
    const known = files.get(path)
    files.set(path, {
      path,
      name: path.split(/[\\/]/).at(-1) ?? path,
      edits: [...(known?.edits ?? []), edit],
      added: plus(known === undefined ? 0 : known.added, edit.added),
      removed: plus(known === undefined ? 0 : known.removed, edit.removed),
    })
  }
  return [...files.values()]
}

export function stepCount(messages: readonly ChatMessage[]): number {
  return messages.filter((message) => message.role === 'tool').length
}

export type TaskOutcome = 'done' | 'stopped' | 'failed' | 'open'

// 'open': no answer at the end, as when the user sent the next request while Claude still worked.
export function taskOutcome(replies: readonly ChatMessage[]): TaskOutcome {
  const last = replies.at(-1)
  if (last === undefined) {
    return 'open'
  }
  if (last.role === 'notice') {
    if ((last.text ?? '').startsWith(INTERRUPT_MARKER)) {
      return 'stopped'
    }
    return last.isError ? 'failed' : 'open'
  }
  return last.role === 'assistant' || isTaskNotification(last) ? 'done' : 'open'
}

// From the request to its last row; null without both times.
export function taskMs(task: ChatTask): number | null {
  const start = Date.parse(task.prompt[0]?.at ?? '')
  const end = Date.parse(task.replies.at(-1)?.at ?? '')
  return Number.isNaN(start) || Number.isNaN(end) || end < start ? null : end - start
}

const NOT_PROSE = /^(#{1,6}\s|```|\||[-*_]{3,}$|>)/

// The first line of the answer as plain text, for a folded request.
export function answerLine(replies: readonly ChatMessage[]): string | null {
  const answer = replies.findLast((message) => message.role === 'assistant')?.text ?? ''
  const line = answer
    .split('\n')
    .map((item) => item.trim())
    .find((item) => item !== '' && !NOT_PROSE.test(item))
  if (line === undefined) {
    return null
  }
  return line
    .replace(/^([-*+]|\d+\.)\s+/, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|__|`/g, '')
}

export function latestTodos(messages: readonly ChatMessage[]): readonly ChatTodo[] {
  return messages.findLast((message) => message.todos !== null)?.todos ?? []
}

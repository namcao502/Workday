import { useSyncExternalStore } from 'react'
import { isRecord } from '../json.js'
import { withQuote } from './chatQuote.js'

// Notes made on passages of a chat, gathered until the next message carries them all to Claude. Kept outside the
// components, so another pane can add one, and in the browser session, so a page refresh does not lose them.

export interface ChatNote {
  readonly id: number
  readonly passage: string
  readonly comment: string
}

const NO_NOTES: readonly ChatNote[] = []
const notes = new Map<string, readonly ChatNote[]>()
const listeners = new Set<() => void>()

function storageKey(session: string): string {
  return `workday.chatNotes.${session}`
}

function isNote(value: unknown): value is ChatNote {
  return (
    isRecord(value) &&
    typeof value['id'] === 'number' &&
    typeof value['passage'] === 'string' &&
    typeof value['comment'] === 'string'
  )
}

function stored(session: string): readonly ChatNote[] {
  try {
    const parsed: unknown = JSON.parse(sessionStorage.getItem(storageKey(session)) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter(isNote) : NO_NOTES
  } catch {
    return NO_NOTES // storage blocked or not ours: start without notes
  }
}

export function notesOf(session: string): readonly ChatNote[] {
  const known = notes.get(session)
  if (known !== undefined) {
    return known
  }
  const loaded = stored(session)
  notes.set(session, loaded)
  return loaded
}

export function setNotes(session: string, next: readonly ChatNote[]): void {
  notes.set(session, next)
  try {
    if (next.length === 0) {
      sessionStorage.removeItem(storageKey(session))
    } else {
      sessionStorage.setItem(storageKey(session), JSON.stringify(next))
    }
  } catch {
    // Storage blocked or full: the notes still live until the page is closed.
  }
  listeners.forEach((listener) => {
    listener()
  })
}

export function addNote(session: string, passage: string, comment: string): void {
  const current = notesOf(session)
  const id = Math.max(0, ...current.map((note) => note.id)) + 1
  setNotes(session, [...current, { id, passage, comment }])
}

export function useChatNotes(session: string): readonly ChatNote[] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => notesOf(session),
  )
}

// One message: each passage quoted with its comment under it, then what was typed. A slash command stays first,
// or Claude Code would not take it as one.
export function withNotes(list: readonly ChatNote[], typed: string): string {
  const text = typed.trim()
  const noted = list
    .reduce((prompt, note) => `${withQuote(prompt, note.passage)}${note.comment.trim()}`, '')
    .trim()
  const parts = text.startsWith('/') ? [text, noted] : [noted, text]
  return parts.filter((part) => part !== '').join('\n\n')
}

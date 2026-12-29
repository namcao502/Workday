import { MAX_ASIDE_TURNS, type AsideTurn } from '@workmate/core'
import { useSyncExternalStore } from 'react'
import { askAside } from '../api/workspaceApi.js'
import { actionErrorText } from '../api/useWork.js'

// The questions asked beside a session's chat. Only here, until the page is reloaded: nothing of them is saved.
export interface Aside {
  readonly open: boolean
  readonly turns: readonly AsideTurn[]
  readonly asking: string | null // the question on its way
  readonly problem: string | null // why the last one got no answer
}

const NONE: Aside = { open: false, turns: [], asking: null, problem: null }
const asides = new Map<string, Aside>()
const listeners = new Set<() => void>()

function read(session: string): Aside {
  return asides.get(session) ?? NONE
}

function change(session: string, changes: Partial<Aside>): void {
  asides.set(session, { ...read(session), ...changes })
  listeners.forEach((listener) => {
    listener()
  })
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useAside(session: string): Aside {
  return useSyncExternalStore(subscribe, () => read(session))
}

export function setAsideOpen(session: string, open: boolean): void {
  change(session, { open })
}

export function toggleAside(session: string): void {
  setAsideOpen(session, !read(session).open)
}

export function clearAside(session: string): void {
  change(session, { turns: [], problem: null })
}

// False when it got no answer, so the box can take the question back. One at a time: the next builds on its answer.
export async function askBeside(session: string, question: string): Promise<boolean> {
  const { turns, asking } = read(session)
  if (asking !== null) {
    return false
  }
  change(session, { open: true, asking: question, problem: null })
  try {
    const response = await askAside(session, question, turns.slice(-MAX_ASIDE_TURNS))
    change(session, { turns: [...read(session).turns, { question, response }], asking: null })
    return true
  } catch (error: unknown) {
    change(session, { asking: null, problem: actionErrorText(error) })
    return false
  }
}

// Ctrl+; as in Claude's desktop app.
export function isAsideKey(event: KeyboardEvent): boolean {
  return event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey && event.key === ';'
}

// "/btw why?" in the message box asks beside the chat; null for any other text.
export function asideQuestion(text: string): string | null {
  const match = /^\/btw(?:\s+([\s\S]*))?$/.exec(text.trim())
  return match === null ? null : (match[1] ?? '')
}

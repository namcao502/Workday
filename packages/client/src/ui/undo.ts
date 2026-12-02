import { useSyncExternalStore } from 'react'

export const UNDO_MS = 8000

export interface UndoOffer {
  readonly id: number
  readonly message: string
  readonly undo: () => Promise<unknown>
}

let current: UndoOffer | null = null
let lastId = 0
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of listeners) {
    listener()
  }
}

// One offer at a time: a newer action's undo replaces the older one, like a snackbar.
export function offerUndo(message: string, undo: () => Promise<unknown>): void {
  lastId += 1
  current = { id: lastId, message, undo }
  emit()
}

// Clears the given offer, or any offer when no id is passed; a stale id leaves a newer offer alone.
export function clearUndo(id?: number): void {
  if (current === null || (id !== undefined && current.id !== id)) {
    return
  }
  current = null
  emit()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useUndoOffer(): UndoOffer | null {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  )
}

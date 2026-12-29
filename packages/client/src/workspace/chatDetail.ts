import { useSyncExternalStore } from 'react'

export type ChatDetail = 'short' | 'full'

const STORAGE_KEY = 'workmate.chat.detail'
const listeners = new Set<() => void>()

export function readChatDetail(): ChatDetail {
  return localStorage.getItem(STORAGE_KEY) === 'full' ? 'full' : 'short'
}

export function setChatDetail(detail: ChatDetail): void {
  if (detail === 'full') {
    localStorage.setItem(STORAGE_KEY, detail)
  } else {
    localStorage.removeItem(STORAGE_KEY)
  }
  for (const listener of listeners) {
    listener()
  }
}

export function toggleChatDetail(): void {
  setChatDetail(readChatDetail() === 'full' ? 'short' : 'full')
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

// Whether requests show their steps opened: one choice for every chat (all stay mounted), kept on this device.
export function useChatDetail(): ChatDetail {
  return useSyncExternalStore(subscribe, readChatDetail)
}

// Ctrl+O, as in Claude Code; the browser would open a file with it.
export function isChatDetailKey(event: KeyboardEvent): boolean {
  return (
    event.ctrlKey &&
    !event.altKey &&
    !event.shiftKey &&
    !event.metaKey &&
    event.key.toLowerCase() === 'o'
  )
}

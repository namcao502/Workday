import type { WorkspaceView } from '@workmate/core'
import { useEffect } from 'react'
import { currentHash } from './appHash.js'
import {
  navigateTo,
  navigateToWorkspace,
  NAV_PAGES,
  workspaceSelectionFromHash,
  type PageId,
  type WorkspaceSelection,
} from './pages.js'

const DIGIT = /^Digit([1-9])$/

function altOnly(event: KeyboardEvent): boolean {
  return event.altKey && !event.ctrlKey && !event.shiftKey && !event.metaKey
}

// Alt+1 to Alt+4 open the pages in sidebar order. The top-row digits only: Alt with the numpad types an
// Alt code on Windows.
export function pageForShortcut(event: KeyboardEvent): PageId | null {
  if (!altOnly(event)) {
    return null
  }
  const match = DIGIT.exec(event.code)
  if (match === null) {
    return null
  }
  return NAV_PAGES[Number(match[1]) - 1] ?? null
}

// The session after the open one (in tab order, wrapping) that waits on the user; null when none does.
export function nextWaitingSession(
  view: WorkspaceView,
  hash: string,
): { readonly tab: string; readonly session: string } | null {
  const waiting = new Set(
    view.sessions.filter((session) => session.wait !== null).map((session) => session.name),
  )
  const order = view.tabs.flatMap((tab) =>
    tab.sessions.map((session) => ({ tab: tab.id, session })),
  )
  const open: WorkspaceSelection = hash.startsWith('#/workspace')
    ? workspaceSelectionFromHash(hash)
    : { tab: null, session: null }
  const at = order.findIndex((entry) => entry.session === open.session)
  const rotated = [...order.slice(at + 1), ...order.slice(0, at + 1)]
  return (
    rotated.find((entry) => waiting.has(entry.session) && entry.session !== open.session) ?? null
  )
}

// Alt+1..4 switch pages; Alt+W jumps to the next Claude session waiting on the user.
export function usePageShortcuts(workspace: WorkspaceView | undefined): void {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (altOnly(event) && event.code === 'KeyW' && workspace !== undefined) {
        const next = nextWaitingSession(workspace, currentHash())
        if (next !== null) {
          event.preventDefault()
          navigateToWorkspace(next.tab, next.session)
        }
        return
      }
      const page = pageForShortcut(event)
      if (page === null) {
        return
      }
      event.preventDefault()
      navigateTo(page)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [workspace])
}

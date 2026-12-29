import { sessionLabel, type AutopilotRequest, type WorkspaceView } from '@workmate/core'
import { useAutopilot } from '../api/autopilotApi.js'
import { useAccess } from '../api/useMe.js'
import { useWorkspace } from '../api/useWorkspace.js'
import { tabLabel } from '../workspace/WorkspaceTabs.js'

export interface WaitingSession {
  readonly name: string
  readonly tabId: string
  readonly label: string // the ticket, with the session when it is not the tab's first
}

export interface Waiting {
  readonly sessions: readonly WaitingSession[]
  readonly requests: readonly AutopilotRequest[]
  readonly count: number
}

// Sessions stopped on a question, a permission or a plan. One that only finished its turn waits for nothing.
export function waitingSessions(view: WorkspaceView | undefined): readonly WaitingSession[] {
  if (view === undefined) {
    return []
  }
  return view.sessions.flatMap((session): readonly WaitingSession[] => {
    const tab = view.tabs.find((candidate) => candidate.sessions.includes(session.name))
    if (tab === undefined || session.wait === null || session.wait === 'finished') {
      return []
    }
    const label =
      tab.sessions[0] === session.name
        ? tabLabel(tab)
        : `${tabLabel(tab)} - ${sessionLabel(session.name, session.title)}`
    return [{ name: session.name, tabId: tab.id, label }]
  })
}

// Everything that goes no further until the user answers, over all tickets.
export function useWaiting(): Waiting {
  const canSee = useAccess().canSee('board')
  const sessions = waitingSessions(useWorkspace().data)
  const all = useAutopilot(canSee).data?.requests ?? []
  const requests = all.filter((request) => request.status === 'asked')
  return { sessions, requests, count: sessions.length + requests.length }
}

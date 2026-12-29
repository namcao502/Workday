import { CircleCheckFill } from '@gravity-ui/icons'
import type { SessionView, WorkspaceTab } from '@workmate/core'
import { t } from '../i18n.js'

// What a session is up to, as its tab shows it: stopped on a question or permission, done and not read yet, or working.
export type Mark = 'needsYou' | 'finished' | 'working'

const STRONGEST_FIRST: readonly Mark[] = ['needsYou', 'finished', 'working']

export function markOf(session: SessionView | undefined): Mark | null {
  if (session === undefined) {
    return null
  }
  if (session.wait !== null) {
    return session.wait === 'finished' ? 'finished' : 'needsYou'
  }
  return session.working ? 'working' : null
}

export function strongestMark(marks: readonly (Mark | null)[]): Mark | null {
  return STRONGEST_FIRST.find((mark) => marks.includes(mark)) ?? null
}

export function markOfTab(tab: WorkspaceTab, sessions: readonly SessionView[]): Mark | null {
  return strongestMark(
    sessions.filter((session) => tab.sessions.includes(session.name)).map(markOf),
  )
}

export function markText(mark: Mark | null): string | null {
  switch (mark) {
    case 'needsYou':
      return t('workspace.claudeIsWaitingForYou')
    case 'finished':
      return t('workspace.claudeIsDone')
    case 'working':
      return t('workspace.claudeIsWorking')
    case null:
      return null
  }
}

// Told apart by shape, not by color alone. The words are the tab's hint and description.
export function SessionMark({ mark }: { readonly mark: Mark | null }): React.JSX.Element | null {
  switch (mark) {
    case 'needsYou':
      return (
        <span
          className="size-2 flex-none rounded-full bg-danger"
          data-mark={mark}
          aria-hidden="true"
        />
      )
    case 'finished':
      return (
        <CircleCheckFill
          className="size-3 flex-none text-success"
          data-mark={mark}
          aria-hidden="true"
        />
      )
    case 'working':
      return (
        <span
          className="size-3 flex-none rounded-full border-2 border-accent border-t-transparent motion-safe:animate-spin"
          data-mark={mark}
          aria-hidden="true"
        />
      )
    case null:
      return null
  }
}

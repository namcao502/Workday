import { t } from '../i18n.js'
import { setHash } from './appHash.js'

export type PageId = 'tickets' | 'workspace' | 'timesheet' | 'insights' | 'settings'

export const PAGE_IDS: readonly PageId[] = [
  'tickets',
  'workspace',
  'timesheet',
  'insights',
  'settings',
]

// What the sidebar and the phone's tab bar list: the report is the Timesheet page's second view.
export const NAV_PAGES: readonly PageId[] = ['tickets', 'workspace', 'timesheet', 'settings']

// The item to highlight for a page.
export function navPageOf(page: PageId): PageId {
  return page === 'insights' ? 'timesheet' : page
}

export const DEFAULT_PAGE: PageId = 'tickets'

export function pageLabel(page: PageId): string {
  switch (page) {
    case 'tickets':
      return t('shell.tickets')
    case 'workspace':
      return t('shell.workspace')
    case 'timesheet':
      return t('shell.timesheet')
    case 'insights':
      return t('shell.insights')
    case 'settings':
      return t('shell.settings')
  }
}

// A phone's tab is about 75px wide: a name that does not fit takes a short form.
export function tabBarLabel(page: PageId): string {
  return page === 'workspace' ? t('shell.workspaceShort') : pageLabel(page)
}

// "#/settings" -> "settings"; anything unknown falls back to the default page.
export function pageFromHash(hash: string): PageId {
  const name = hash.replace(/^#\/?/, '').split('?')[0]?.split('/')[0]
  return PAGE_IDS.find((page) => page === name) ?? DEFAULT_PAGE
}

export function navigateTo(page: PageId): void {
  setHash(`#/${page}`)
}

export interface WorkspaceSelection {
  readonly tab: string | null
  readonly session: string | null
}

// "#/workspace/MDP-1/MDP-1~2" -> { tab: "MDP-1", session: "MDP-1~2" }; the selection lives only in the URL.
export function workspaceSelectionFromHash(hash: string): WorkspaceSelection {
  const [, tab, session] = hash.replace(/^#\/?/, '').split('?')[0]?.split('/') ?? []
  return {
    tab: tab === undefined || tab === '' ? null : decodeURIComponent(tab),
    session: session === undefined || session === '' ? null : decodeURIComponent(session),
  }
}

// "#/workspace/MDP-1?teams=<id>" -> the Teams conversation a notice points at; null when the hash has none.
export function teamsConversationFromHash(hash: string): string | null {
  const query = hash.split('?')[1]
  return query === undefined ? null : new URLSearchParams(query).get('teams')
}

// "#/tickets?update=MDP-1" -> the ticket whose Jira comparison a desktop or phone notice opens.
export function ticketUpdateFromHash(hash: string): string | null {
  const query = hash.split('?')[1]
  return query === undefined ? null : new URLSearchParams(query).get('update')
}

// "#/tickets?agent=1" -> a notification asks to show the agent's requests and log.
export function autopilotFromHash(hash: string): boolean {
  const query = hash.split('?')[1]
  return query !== undefined && new URLSearchParams(query).get('agent') === '1'
}

export interface BoardTarget {
  readonly view: 'available' | null
  readonly key: string | null
}

// "#/tickets?view=available" / "#/tickets?key=MDP-1" -> the board tab or row a notice points at; null when none.
export function boardTargetFromHash(hash: string): BoardTarget | null {
  const query = hash.split('?')[1]
  if (query === undefined) {
    return null
  }
  const params = new URLSearchParams(query)
  const view = params.get('view') === 'available' ? 'available' : null
  const key = params.get('key')
  return view === null && key === null ? null : { view, key }
}

export function navigateToBoard(target: BoardTarget): void {
  const query =
    target.view !== null
      ? `?view=${target.view}`
      : target.key === null
        ? ''
        : `?key=${encodeURIComponent(target.key)}`
  setHash(`#/tickets${query}`)
}

export function navigateToWorkspace(
  tab: string | null,
  session: string | null = null,
  teamsConversation: string | null = null,
): void {
  const parts = [tab, tab === null ? null : session].filter((part) => part !== null)
  const query =
    tab === null || teamsConversation === null
      ? ''
      : `?teams=${encodeURIComponent(teamsConversation)}`
  setHash(`#/workspace${parts.map((part) => `/${encodeURIComponent(part)}`).join('')}${query}`)
}

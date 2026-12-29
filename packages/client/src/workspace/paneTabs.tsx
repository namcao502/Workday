import { t } from '../i18n.js'
import { SEGMENT_GROUP, segmentClass } from '../ui/segmentedStyle.js'
import { useTeamsPending } from './teams/useTeams.js'

export type LeftTab = 'changes' | 'files' | 'teams'
// A phone shows one pane at a time: the chat, or one tab of the left pane.
export type PhonePane = 'chat' | LeftTab

const TAB_STORAGE_PREFIX = 'workmate.leftTab.'
const DEFAULT_TAB: LeftTab = 'files'

// The pane tab each workspace tab was left on; Teams only counts for a ticket.
export function readTab(tabId: string, isTicket: boolean): LeftTab {
  const stored = localStorage.getItem(TAB_STORAGE_PREFIX + tabId)
  if (stored === 'changes' || (stored === 'teams' && isTicket)) {
    return stored
  }
  return DEFAULT_TAB
}

// The default drops its entry, so storage does not grow with every ticket ever opened.
export function writeTab(tabId: string, tab: LeftTab): void {
  if (tab === DEFAULT_TAB) {
    localStorage.removeItem(TAB_STORAGE_PREFIX + tabId)
  } else {
    localStorage.setItem(TAB_STORAGE_PREFIX + tabId, tab)
  }
}

export const SHOW_CHANGES_EVENT = 'workmate:show-changes'

// Opens the tab's Changes. Stored first: a hidden pane is not mounted, and reads it as it comes back.
export function showChanges(tabId: string): void {
  writeTab(tabId, 'changes')
  window.dispatchEvent(new CustomEvent<string>(SHOW_CHANGES_EVENT, { detail: tabId }))
}

export function TeamsTabButton({
  ticket,
  viewPending,
  selected,
  onSelect,
}: {
  readonly ticket: string
  readonly viewPending: boolean // the open Teams view's own pending list
  readonly selected: boolean
  readonly onSelect: () => void
}): React.JSX.Element {
  const pending = useTeamsPending(ticket) || viewPending
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      className={segmentClass(selected)}
      onClick={onSelect}
    >
      Teams
      {pending ? (
        <span
          className="size-2 flex-none rounded-full bg-danger"
          role="img"
          aria-label={t('workspace.newMessages')}
        />
      ) : null}
    </button>
  )
}

interface PaneTabsProps {
  readonly tabId: string
  readonly isTicket: boolean
  readonly current: PhonePane
  readonly withChat: boolean // a phone adds the chat in front: one row picks any pane
  readonly viewPending?: boolean
  readonly onPick: (pane: PhonePane) => void
}

// Changes / Files / Teams, and on a phone the chat before them.
export function PaneTabs({
  tabId,
  isTicket,
  current,
  withChat,
  viewPending = false,
  onPick,
}: PaneTabsProps): React.JSX.Element {
  const plain: readonly { readonly pane: PhonePane; readonly label: string }[] = [
    ...(withChat ? [{ pane: 'chat' as const, label: t('workspace.chatPane') }] : []),
    { pane: 'changes', label: t('workspace.changes') },
    { pane: 'files', label: t('workspace.files') },
  ]
  return (
    <div role="tablist" className={SEGMENT_GROUP}>
      {plain.map(({ pane, label }) => (
        <button
          key={pane}
          type="button"
          role="tab"
          aria-selected={current === pane}
          className={segmentClass(current === pane)}
          onClick={() => {
            onPick(pane)
          }}
        >
          {label}
        </button>
      ))}
      {isTicket ? (
        <TeamsTabButton
          ticket={tabId}
          viewPending={current === 'teams' && viewPending}
          selected={current === 'teams'}
          onSelect={() => {
            onPick('teams')
          }}
        />
      ) : null}
    </div>
  )
}

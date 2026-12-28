import { Terminal } from '@gravity-ui/icons'
import { useAccess } from '../api/useMe.js'
import { t } from '../i18n.js'
import { Tip } from '../ui/Tip.js'
import type { RowViewId } from './boardView.js'
import type { RowWorkspace } from './RowMenu.js'

interface TicketSummaryProps {
  readonly ticketKey: string
  readonly summary: string
  readonly view: RowViewId
  readonly workspace: RowWorkspace | undefined
  readonly oneLine: boolean // the table cuts a long summary; a card wraps it
}

// The summary opens the ticket's workspace: a ticket being worked on, or any that still has a tab there.
export function TicketSummary({
  ticketKey,
  summary,
  view,
  workspace,
  oneLine,
}: TicketSummaryProps): React.JSX.Element {
  const canAct = useAccess().canAct('board')
  const hasTab = workspace?.openKeys.has(ticketKey) === true
  const text = oneLine ? (
    <Tip className="block truncate" content={summary} whenTruncated>
      {summary}
    </Tip>
  ) : (
    <span className="[overflow-wrap:anywhere]">{summary}</span>
  )
  if (workspace === undefined || !canAct || (view !== 'working' && !hasTab)) {
    return <div className="min-w-0">{text}</div>
  }
  return (
    <button
      type="button"
      className="flex w-full min-w-0 cursor-pointer items-center gap-2 text-left hover:text-accent"
      disabled={workspace.starting.has(ticketKey)}
      onClick={() => {
        workspace.onOpen(ticketKey)
      }}
    >
      <span className="min-w-0">{text}</span>
      {hasTab ? (
        <Tip className="flex flex-none" content={t('board.hasWorkspaceTab')}>
          <Terminal
            className="size-4 text-accent"
            role="img"
            aria-label={t('board.hasWorkspaceTab')}
          />
        </Tip>
      ) : null}
    </button>
  )
}

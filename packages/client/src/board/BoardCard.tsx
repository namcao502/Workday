import { Card } from '@heroui/react'
import type { BoardRow } from '@workmate/core'
import { t } from '../i18n.js'
import { groupsOf, prsOf, readyToTestFor, type BoardListProps } from './BoardTable.js'
import { GroupHeading } from './GroupHeading.js'
import { KeyPill } from './KeyPill.js'
import { ParentLink } from './ParentLink.js'
import { PriorityText } from './PriorityText.js'
import { PrPills } from './PrPills.js'
import { RowDate } from './RowDate.js'
import { RowMenu, useRowMenuOpen } from './RowMenu.js'
import { StatusText } from './StatusText.js'
import { WaitedDays } from './ticketStageText.js'
import { TicketSummary } from './TicketSummary.js'

const LIST = 'm-0 flex list-none flex-col gap-2 p-0'

// The phone's list. As few lines as a ticket needs: key, priority, PRs and menu; the summary; then its small print.
export function BoardCards({
  rows,
  view,
  language,
  onAction,
  workspace,
  work,
}: BoardListProps): React.JSX.Element {
  const menu = useRowMenuOpen()
  const groups = groupsOf(work, view, rows)
  const isGrouped = groups !== null

  function renderCard(row: BoardRow, sharedStatus: boolean): React.JSX.Element {
    const stage = work?.stages[row.ticket.key]
    return (
      <li
        key={row.ticket.key}
        data-ticket-key={row.ticket.key}
        onContextMenu={(event) => {
          menu.onContextMenu(row.ticket.key, event)
        }}
      >
        <Card className="gap-1 p-2.5">
          <div className="flex items-center gap-2">
            <KeyPill ticketKey={row.ticket.key} url={row.url} />
            {row.ticket.devPriority === null ? null : (
              <PriorityText
                devPriority={row.ticket.devPriority}
                text={`P${String(row.ticket.devPriority)}`}
              />
            )}
            <span className="flex-1" />
            <PrPills
              prs={prsOf(work, view, row.ticket.key)}
              repoLabels={work?.repoLabels ?? {}}
              className=""
              showState
            />
            <RowMenu
              ticketKey={row.ticket.key}
              view={view}
              workspace={workspace}
              onReadyToTest={readyToTestFor(work, row.ticket.key)}
              open={menu.isOpen(row.ticket.key)}
              onOpenChange={(open) => {
                menu.setOpen(row.ticket.key, open)
              }}
              onAction={(action) => {
                onAction(row.ticket.key, action)
              }}
            />
          </div>
          <TicketSummary
            ticketKey={row.ticket.key}
            summary={row.ticket.summary}
            view={view}
            workspace={workspace}
            oneLine={false}
          />
          <div className="flex flex-wrap items-center gap-x-3 text-xs text-muted">
            <ParentLink row={row} />
            {row.ticket.status === null || sharedStatus ? null : (
              <StatusText
                status={row.ticket.status}
                statusCategory={row.ticket.statusCategory}
                quietDone={view === 'done'}
              />
            )}
            {!isGrouped || stage?.days == null ? null : (
              <span>
                {t('board.waited')} <WaitedDays stage={stage} />
              </span>
            )}
            {row.ticket.dueDate === null && row.ticket.eta === null ? null : (
              <span>
                {row.ticket.dueDate === null ? null : `${t('board.due')} `}
                <RowDate row={row} language={language} />
              </span>
            )}
          </div>
        </Card>
      </li>
    )
  }

  if (groups === null) {
    return <ul className={LIST}>{rows.map((row) => renderCard(row, false))}</ul>
  }
  return (
    <div className="flex flex-col gap-4">
      {groups.map((group) => (
        <section key={group.id} className="flex flex-col gap-2">
          <h2 className="heading-sub m-0">
            <GroupHeading group={group} />
          </h2>
          <ul className={LIST}>
            {group.rows.map((row) => renderCard(row, group.status !== null))}
          </ul>
        </section>
      ))}
    </div>
  )
}

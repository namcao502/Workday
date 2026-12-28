import { Card } from '@heroui/react'
import { formatDateOnly, t } from '../i18n.js'
import { prsOf, readyToTestFor, stageOf, type BoardListProps } from './BoardTable.js'
import { dueUrgencyOf, etaUrgencyOf } from './boardView.js'
import { DueDate } from './DueDate.js'
import { KeyPill } from './KeyPill.js'
import { PriorityText } from './PriorityText.js'
import { PrPills } from './PrPills.js'
import { RowMenu, useRowMenuOpen } from './RowMenu.js'
import { StageBar, stageText } from './StageBar.js'
import { StatusText } from './StatusText.js'
import { TicketSummary } from './TicketSummary.js'

export function BoardCards({
  rows,
  view,
  language,
  onAction,
  workspace,
  work,
}: BoardListProps): React.JSX.Element {
  const menu = useRowMenuOpen()
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {rows.map((row) => {
        const stage = stageOf(work, view, row.ticket.key)
        return (
          <li
            key={row.ticket.key}
            data-ticket-key={row.ticket.key}
            onContextMenu={(event) => {
              menu.onContextMenu(row.ticket.key, event)
            }}
          >
            <Card className="gap-2 p-3">
              <div className="flex items-center justify-between gap-2">
                <KeyPill ticketKey={row.ticket.key} url={row.url} />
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
              <PrPills
                prs={prsOf(work, view, row.ticket.key)}
                repoLabels={work?.repoLabels ?? {}}
              />
              {/* A phone has no hover, so the words stand beside the bar. */}
              {stage === undefined ? null : (
                <div className="flex items-center gap-2 text-sm text-muted">
                  <StageBar stage={stage} />
                  <span aria-hidden="true">{stageText(stage)}</span>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
                {row.ticket.status === null ? null : (
                  <StatusText
                    status={row.ticket.status}
                    statusCategory={row.ticket.statusCategory}
                  />
                )}
                {row.ticket.dueDate === null ? null : (
                  <span>
                    {t('board.due')}{' '}
                    <DueDate
                      urgency={dueUrgencyOf(row)}
                      text={formatDateOnly(row.ticket.dueDate, language)}
                    />
                  </span>
                )}
                {row.ticket.eta === null ? null : (
                  <span>
                    ETA{' '}
                    <DueDate
                      urgency={etaUrgencyOf(row)}
                      text={formatDateOnly(row.ticket.eta, language)}
                    />
                  </span>
                )}
                {row.ticket.devPriority === null ? null : (
                  <PriorityText
                    devPriority={row.ticket.devPriority}
                    text={`P${String(row.ticket.devPriority)}`}
                  />
                )}
              </div>
            </Card>
          </li>
        )
      })}
    </ul>
  )
}

import { Card } from '@heroui/react'
import type { BoardAction, BoardRow, TicketPr, TicketStage } from '@workmate/core'
import { formatDateOnly, t, type Language } from '../i18n.js'
import { dueUrgencyOf, etaUrgencyOf, type RowViewId } from './boardView.js'
import { DueDate } from './DueDate.js'
import { KeyPill } from './KeyPill.js'
import { PriorityText } from './PriorityText.js'
import { PrPills } from './PrPills.js'
import { RowMenu, useRowMenuOpen, type RowWorkspace } from './RowMenu.js'
import { StageBar } from './StageBar.js'
import { StatusText } from './StatusText.js'
import { TicketSummary } from './TicketSummary.js'
import { useMedium } from '../shell/useNarrow.js'
import { Tip } from '../ui/Tip.js'

// What /api/work adds to a row: its PR pills and the Ready to Test menu item.
export interface RowWork {
  readonly prs: Readonly<Record<string, readonly TicketPr[]>>
  readonly repoLabels: Readonly<Record<string, string>>
  readonly readyToTest: Readonly<Record<string, readonly string[]>>
  readonly stages: Readonly<Record<string, TicketStage>>
  readonly onReadyToTest: (ticketKey: string, steps: readonly string[]) => void
}

// The menu's Ready to Test callback for a row, or undefined without steps left.
export function readyToTestFor(work: RowWork | undefined, key: string): (() => void) | undefined {
  const steps = work?.readyToTest[key]
  return work === undefined || steps === undefined
    ? undefined
    : () => {
        work.onReadyToTest(key, steps)
      }
}

export interface BoardListProps {
  readonly rows: readonly BoardRow[]
  readonly view: RowViewId
  readonly language: Language
  readonly onAction: (ticketKey: string, action: BoardAction) => void
  readonly workspace?: RowWorkspace | undefined
  readonly work?: RowWork | undefined
}

// Pills show on Working and Done rows only.
export function prsOf(
  work: RowWork | undefined,
  view: RowViewId,
  key: string,
): readonly TicketPr[] {
  return view === 'dismissed' ? [] : (work?.prs[key] ?? [])
}

// The bar is for work on its way: Done and dismissed rows, and Available ones, have none.
export function stageOf(
  work: RowWork | undefined,
  view: RowViewId,
  key: string,
): TicketStage | undefined {
  return view === 'dismissed' ? undefined : work?.stages[key]
}

export function BoardTable({
  rows,
  view,
  language,
  onAction,
  workspace,
  work,
}: BoardListProps): React.JSX.Element {
  const menu = useRowMenuOpen()
  // Short of full HD the two dates share a column, so the summary keeps a readable width.
  const oneDateColumn = useMedium()
  const th = 'px-3 py-2 text-left text-xs font-normal text-muted'
  const td = 'px-3 py-2'
  // Columns holding a pill or a short label are centered; the summary stays left.
  const thCenter = `${th.replace('text-left', 'text-center')} whitespace-nowrap`
  const tdCenter = `${td} whitespace-nowrap text-center`
  // A column of its own so the PR buttons line up; left out when no row has one.
  const hasPrs = rows.some((row) => prsOf(work, view, row.ticket.key).length !== 0)
  const hasPriority = rows.some((row) => row.ticket.devPriority !== null)
  return (
    <Card className="animate-fade-in overflow-hidden p-0">
      <table className="w-full text-sm">
        <thead>
          <tr>
            <th className={thCenter}>{t('board.key')}</th>
            <th className={th}>{t('board.summary')}</th>
            {hasPrs ? <th className={thCenter}>PR</th> : null}
            <th className={thCenter}>{t('board.status')}</th>
            {oneDateColumn ? (
              <th className={thCenter}>{`${t('board.due')} / ${t('board.eta')}`}</th>
            ) : (
              <>
                <th className={thCenter}>{t('board.due')}</th>
                <th className={thCenter}>{t('board.eta')}</th>
              </>
            )}
            {hasPriority ? (
              <th className={thCenter}>
                <Tip content={t('board.devPriority')}>{t('board.priority')}</Tip>
              </th>
            ) : null}
            <th className={th}>
              <span className="sr-only">{t('board.actions')}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const stage = stageOf(work, view, row.ticket.key)
            const due =
              row.ticket.dueDate === null ? null : (
                <DueDate
                  urgency={dueUrgencyOf(row)}
                  text={formatDateOnly(row.ticket.dueDate, language)}
                />
              )
            const eta =
              row.ticket.eta === null ? null : (
                <DueDate
                  urgency={etaUrgencyOf(row)}
                  text={formatDateOnly(row.ticket.eta, language)}
                />
              )
            return (
              <tr
                key={row.ticket.key}
                data-ticket-key={row.ticket.key}
                onContextMenu={(event) => {
                  menu.onContextMenu(row.ticket.key, event)
                }}
              >
                <td className={tdCenter}>
                  <KeyPill ticketKey={row.ticket.key} url={row.url} />
                </td>
                {/* max-w-0 lets the cell shrink, so a long summary cuts to one line instead of growing the row. */}
                <td className={`${td} w-full max-w-0`}>
                  <TicketSummary
                    ticketKey={row.ticket.key}
                    summary={row.ticket.summary}
                    view={view}
                    workspace={workspace}
                    oneLine
                  />
                </td>
                {hasPrs ? (
                  <td className={tdCenter}>
                    <PrPills
                      prs={prsOf(work, view, row.ticket.key)}
                      repoLabels={work?.repoLabels ?? {}}
                      className=""
                      showState
                    />
                  </td>
                ) : null}
                <td className={tdCenter}>
                  {row.ticket.status === null ? null : (
                    <StatusText
                      status={row.ticket.status}
                      statusCategory={row.ticket.statusCategory}
                    />
                  )}
                  {stage === undefined ? null : (
                    <span className="flex justify-center">
                      <StageBar stage={stage} showDays />
                    </span>
                  )}
                </td>
                {oneDateColumn ? (
                  <td className={tdCenter}>
                    {due === null ? null : <div>{due}</div>}
                    {eta === null ? null : (
                      <div className="text-xs text-muted">
                        {t('board.eta')} {eta}
                      </div>
                    )}
                  </td>
                ) : (
                  <>
                    <td className={tdCenter}>{due}</td>
                    <td className={tdCenter}>{eta}</td>
                  </>
                )}
                {hasPriority ? (
                  <td className={tdCenter}>
                    {row.ticket.devPriority === null ? null : (
                      <PriorityText
                        devPriority={row.ticket.devPriority}
                        text={`P${String(row.ticket.devPriority)}`}
                      />
                    )}
                  </td>
                ) : null}
                <td className={td}>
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
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </Card>
  )
}

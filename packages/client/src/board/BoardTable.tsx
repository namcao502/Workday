import { Card } from '@heroui/react'
import type { BoardAction, BoardRow, TicketPr, TicketStage } from '@workmate/core'
import { formatDateOnly, t, type Language } from '../i18n.js'
import {
  dueUrgencyOf,
  etaUrgencyOf,
  groupRows,
  type RowGroup,
  type RowViewId,
} from './boardView.js'
import { DueDate } from './DueDate.js'
import { GroupHeading } from './GroupHeading.js'
import { KeyPill } from './KeyPill.js'
import { PriorityText } from './PriorityText.js'
import { PrPills } from './PrPills.js'
import { RowMenu, useRowMenuOpen, type RowWorkspace } from './RowMenu.js'
import { StatusText } from './StatusText.js'
import { WaitedDays } from './ticketStageText.js'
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

// Working tickets by who they wait for; every other view is one list.
export function groupsOf(
  work: RowWork | undefined,
  view: RowViewId,
  rows: readonly BoardRow[],
): readonly RowGroup[] | null {
  return view === 'working' ? groupRows(rows, work?.stages) : null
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
  const groups = groupsOf(work, view, rows)
  // A status a whole group shares is on its heading, so the column shows only when some group has several.
  const hasStatus = groups === null || groups.some((group) => group.status === null)
  const hasDays =
    groups !== null && rows.some((row) => typeof work?.stages[row.ticket.key]?.days === 'number')
  const columns =
    3 + (hasPrs ? 1 : 0) + (hasStatus ? 1 : 0) + (hasDays ? 1 : 0) + (oneDateColumn ? 1 : 2)
  function renderRow(row: BoardRow, sharedStatus: boolean): React.JSX.Element {
    const stage = work?.stages[row.ticket.key]
    const due =
      row.ticket.dueDate === null ? null : (
        <DueDate urgency={dueUrgencyOf(row)} text={formatDateOnly(row.ticket.dueDate, language)} />
      )
    const eta =
      row.ticket.eta === null ? null : (
        <DueDate urgency={etaUrgencyOf(row)} text={formatDateOnly(row.ticket.eta, language)} />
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
          <div className="flex items-center gap-2">
            {row.ticket.devPriority === null ? null : (
              <Tip className="shrink-0" content={t('board.devPriority')}>
                <PriorityText
                  devPriority={row.ticket.devPriority}
                  text={`P${String(row.ticket.devPriority)}`}
                />
              </Tip>
            )}
            <div className="min-w-0 flex-1">
              <TicketSummary
                ticketKey={row.ticket.key}
                summary={row.ticket.summary}
                view={view}
                workspace={workspace}
                oneLine
              />
            </div>
          </div>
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
        {hasStatus ? (
          <td className={tdCenter}>
            {row.ticket.status === null || sharedStatus ? null : (
              <StatusText status={row.ticket.status} statusCategory={row.ticket.statusCategory} />
            )}
          </td>
        ) : null}
        {hasDays ? (
          <td className={tdCenter}>{stage === undefined ? null : <WaitedDays stage={stage} />}</td>
        ) : null}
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
  }

  return (
    <Card className="animate-fade-in overflow-hidden p-0">
      <table className="w-full text-sm">
        <thead>
          <tr>
            <th className={thCenter}>{t('board.key')}</th>
            <th className={th}>{t('board.summary')}</th>
            {hasPrs ? <th className={thCenter}>PR</th> : null}
            {hasStatus ? <th className={thCenter}>{t('board.status')}</th> : null}
            {hasDays ? <th className={thCenter}>{t('board.waited')}</th> : null}
            {oneDateColumn ? (
              <th className={thCenter}>{`${t('board.due')} / ${t('board.eta')}`}</th>
            ) : (
              <>
                <th className={thCenter}>{t('board.due')}</th>
                <th className={thCenter}>{t('board.eta')}</th>
              </>
            )}
            <th className={th}>
              <span className="sr-only">{t('board.actions')}</span>
            </th>
          </tr>
        </thead>
        {groups === null ? (
          <tbody>{rows.map((row) => renderRow(row, false))}</tbody>
        ) : (
          groups.map((group) => (
            <tbody key={group.id}>
              <tr>
                <th colSpan={columns} scope="colgroup" className="px-3 pt-4 pb-1 text-left">
                  <GroupHeading group={group} />
                </th>
              </tr>
              {group.rows.map((row) => renderRow(row, group.status !== null))}
            </tbody>
          ))
        )}
      </table>
    </Card>
  )
}

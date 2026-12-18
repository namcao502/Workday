import { weekTicketTotals, type HrmTask, type QueueEntry } from '@workday/core'
import { Card } from '@heroui/react'
import { KeyPill } from '../board/KeyPill.js'
import { t } from '../i18n.js'
import { POINTED_ROW } from './TicketRows.js'
import { formatMinutes } from './timesheetText.js'
import { Tip } from '../ui/Tip.js'

interface WeekTotalsProps {
  readonly hrmTasks: readonly HrmTask[] | null
  readonly queue: readonly QueueEntry[]
  readonly weekdays: readonly string[]
  readonly urlFor: (key: string) => string
  readonly summaries: Readonly<Record<string, string>> // ticket key -> Jira summary
  readonly pointed: string | null // the ticket under the pointer, lit up here too
  readonly onPoint: (key: string | null) => void
}

export function WeekTotals({
  hrmTasks,
  queue,
  weekdays,
  urlFor,
  summaries,
  pointed,
  onPoint,
}: WeekTotalsProps): React.JSX.Element | null {
  const totals = weekTicketTotals(hrmTasks, queue, weekdays)
  if (totals.length === 0) {
    return null
  }
  return (
    // The days show only keys; here each ticket has room for its summary.
    <Card render={(props) => <section {...props} aria-label={t('timesheet.thisWeekByTicket')} />}>
      <Card.Header>
        <Card.Title className="heading-card" render={(props) => <h2 {...props} />}>
          {t('timesheet.thisWeekByTicket')}
        </Card.Title>
      </Card.Header>
      <Card.Content className="flex flex-col gap-2">
        {totals.map((total) => (
          <div
            key={total.key}
            className={`flex items-center gap-2 ${total.key === pointed ? POINTED_ROW : ''}`}
            data-ticket={total.key}
            data-highlighted={String(total.key === pointed)}
            onMouseEnter={() => {
              onPoint(total.key)
            }}
            onMouseLeave={() => {
              onPoint(null)
            }}
          >
            <KeyPill ticketKey={total.key} url={urlFor(total.key)} />
            <Tip
              className="min-w-0 flex-1 truncate text-sm text-muted"
              content={summaries[total.key] ?? ''}
              whenTruncated
            >
              {summaries[total.key] ?? ''}
            </Tip>
            <span className="text-sm tabular-nums">{formatMinutes(total.minutes)}</span>
          </div>
        ))}
      </Card.Content>
    </Card>
  )
}

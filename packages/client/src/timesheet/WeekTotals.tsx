import { weekTicketTotals, type HrmTask, type QueueEntry } from '@workmate/core'
import { Button, Card } from '@heroui/react'
import { Plus } from '@gravity-ui/icons'
import { KeyPill } from '../board/KeyPill.js'
import { t } from '../i18n.js'
import { POINTED_ROW } from './TicketRows.js'
import { formatMinutes } from './timesheetText.js'
import { Tip } from '../ui/Tip.js'

interface WeekTotalsAdd {
  readonly day: string // the picked day, as shown to the user
  readonly dayKeys: ReadonlySet<string> // what the picked day already holds
  readonly busy: boolean
  readonly onAdd: (key: string) => void
  readonly onDrag: (key: string | null) => void
}

interface WeekTotalsProps {
  readonly hrmTasks: readonly HrmTask[] | null
  readonly queue: readonly QueueEntry[]
  readonly weekdays: readonly string[]
  readonly urlFor: (key: string) => string
  readonly summaries: Readonly<Record<string, string>> // ticket key -> Jira summary
  readonly pointed: string | null // the ticket under the pointer, lit up here too
  readonly onPoint: (key: string | null) => void
  readonly add?: WeekTotalsAdd // absent on a device that may only look
}

export function WeekTotals({
  hrmTasks,
  queue,
  weekdays,
  urlFor,
  summaries,
  pointed,
  onPoint,
  add,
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
        {add === undefined ? null : (
          <Card.Description className="max-[719px]:hidden">
            {t('timesheet.dragToDay')}
          </Card.Description>
        )}
      </Card.Header>
      <Card.Content className="flex flex-col gap-2">
        {totals.map((total) => (
          <div
            key={total.key}
            className={`flex items-center gap-2 ${add === undefined ? '' : 'cursor-grab'} ${total.key === pointed ? POINTED_ROW : ''}`}
            draggable={add !== undefined}
            onDragStart={(event) => {
              event.dataTransfer.effectAllowed = 'copy'
              event.dataTransfer.setData('text/plain', total.key)
              add?.onDrag(total.key)
            }}
            onDragEnd={() => {
              add?.onDrag(null)
            }}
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
            {/* The same without a drag, for a phone or a keyboard. */}
            {add === undefined ? null : add.dayKeys.has(total.key) ? (
              <span className="w-8 shrink-0" />
            ) : (
              <Tip content={t('timesheet.addTicketToDay', { ticket: total.key, day: add.day })}>
                <Button
                  isIconOnly
                  size="sm"
                  variant="ghost"
                  isDisabled={add.busy}
                  aria-label={t('timesheet.addTicketToDay', { ticket: total.key, day: add.day })}
                  onPress={() => {
                    add.onAdd(total.key)
                  }}
                >
                  <Plus aria-hidden="true" />
                </Button>
              </Tip>
            )}
          </div>
        ))}
      </Card.Content>
    </Card>
  )
}

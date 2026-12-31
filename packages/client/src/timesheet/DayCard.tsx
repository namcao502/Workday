import { Button, Card, Chip } from '@heroui/react'
import { CalendarXmark } from '@gravity-ui/icons'
import {
  entryMinutes,
  isHrmClosed,
  minutesUntilRun,
  queueDayState,
  type HrmTask,
  type LogDayView,
  type WeekReviewItem,
  type ZonedClock,
} from '@workmate/core'
import { useState } from 'react'
import { useAccess } from '../api/useMe.js'
import { t, type Language } from '../i18n.js'
import { ActionMenu } from '../ui/ActionMenu.js'
import { EditHoursDialog } from './EditHoursDialog.js'
import { holidayName } from './holidayName.js'
import { TicketRows } from './TicketRows.js'
import type { CellTone, MatrixCell } from './weekCells.js'
import { dayHeader, DONE_MARK, formatMinutes, issueText, queueStatusText } from './timesheetText.js'
import { Tip } from '../ui/Tip.js'
import { SkeletonRows } from '../ui/Skeleton.js'

const SECONDS_PER_MINUTE = 60
const MINUTES_PER_HOUR = 60

export interface DayCardProps {
  readonly day: LogDayView
  readonly clock: ZonedClock
  readonly language: Language
  readonly logTime: string
  readonly logTimeMinutes: number
  readonly selected: boolean
  readonly hrm?: MatrixCell | null // the day's HRM hours; absent until TSC and HRM are connected
  readonly summaries: Readonly<Record<string, string>> // ticket key -> Jira summary, for queued tickets
  readonly extra?: React.ReactNode // shown under the body: the picked day's worked-on suggestions
  readonly compact?: boolean // a phone: an empty day, and a done one until it is picked, is one line
  readonly canLog: boolean
  readonly working: boolean
  readonly reading: boolean // the week read is still running: an empty day may only be unread
  readonly hrmTasks: readonly HrmTask[]
  readonly review: readonly WeekReviewItem[]
  readonly urlFor: (key: string) => string
  readonly pointed: string | null // the ticket under the pointer, lit up here too
  readonly onPoint: (key: string | null) => void
  readonly onSelect: (date: string) => void
  readonly onLogNow: (date: string) => void
  readonly onSaveMinutes: (
    date: string,
    tickets: readonly string[],
    minutes: readonly number[],
  ) => void
  readonly onRemove: (date: string, key: string) => void
  readonly onDropTicket?: (() => void) | undefined // set while a ticket this day can take is dragged
}

function stateLabel(props: DayCardProps): string {
  const { day } = props
  switch (day.state) {
    case 'off':
      return day.coverage?.holiday == null ? t('timesheet.leave') : t('timesheet.publicHoliday')
    case 'logged':
      return `${DONE_MARK} ${formatMinutes(Math.round((day.coverage?.hrmHours ?? 0) * MINUTES_PER_HOUR))}`
    case 'queued':
      return t('timesheet.queued')
    case 'future':
      return t('timesheet.notYet')
    case 'empty':
      return ''
  }
}

function tscLine(day: LogDayView): string {
  const coverage = day.coverage
  if (coverage === null) {
    return ''
  }
  if (coverage.tscState === 'read') {
    const text = (coverage.tscText ?? '').trim()
    return text === '' ? 'TSC -' : `TSC ${DONE_MARK} ${text}`
  }
  return coverage.tscState === 'failed' ? t('timesheet.tscNotRead') : t('timesheet.tscNotReadYet')
}

function LoggedBody({ props }: { readonly props: DayCardProps }): React.JSX.Element {
  const { day, hrmTasks, review } = props
  const tasks = hrmTasks.filter((task) => task.date === day.date && task.workingSeconds > 0)
  const items = review.filter((item) => item.date === day.date)
  const tooltip = items.map((item) => `${item.ticketKey}: ${issueText(item)}`).join('\n')
  return (
    <>
      {tasks.length === 0 ? null : (
        <TicketRows
          rows={tasks.map((task) => ({
            key: task.ticketKey,
            minutes: Math.round(task.workingSeconds / SECONDS_PER_MINUTE),
            summary: task.summary,
          }))}
          urlFor={props.urlFor}
          showSummary={false}
          pointed={props.pointed}
          onPoint={props.onPoint}
        />
      )}
      <p className="text-sm">{tscLine(day)}</p>
      {items.length === 0 ? null : (
        <p className="text-sm text-warning">
          <Tip content={tooltip}>
            {t('timesheet.ticketSToCheck', { length: String(items.length) })}
          </Tip>
        </p>
      )}
    </>
  )
}

// A queued day's menu: its hours are edited in a dialog rather than inline on the card.
function QueuedMenu({ props }: { readonly props: DayCardProps }): React.JSX.Element | null {
  const entry = props.day.queued
  const canAct = useAccess().canAct('timesheet')
  const [editing, setEditing] = useState(false)
  if (entry === null || !canAct) {
    return null
  }
  const minutes = entryMinutes(entry)
  return (
    <>
      <ActionMenu
        size="sm"
        label={t('timesheet.dayActions')}
        actions={[
          {
            label: t('timesheet.editHours'),
            disabled: props.working,
            onSelect: () => {
              setEditing(true)
            },
          },
        ]}
      />
      {editing ? (
        <EditHoursDialog
          dayLabel={dayHeader(entry.date, props.language)}
          rows={entry.tickets.map((key, index) => ({
            key,
            minutes: minutes[index] ?? 0,
            summary: props.summaries[key] ?? null,
          }))}
          urlFor={props.urlFor}
          onSave={(next) => {
            props.onSaveMinutes(entry.date, entry.tickets, next)
          }}
          onRemove={(key) => {
            props.onRemove(entry.date, key)
          }}
          onClose={() => {
            setEditing(false)
          }}
        />
      ) : null}
    </>
  )
}

function QueuedBody({ props }: { readonly props: DayCardProps }): React.JSX.Element | null {
  const { day, clock, logTime, logTimeMinutes, language } = props
  const entry = day.queued
  const canAct = useAccess().canAct('timesheet')
  if (entry === null) {
    return null
  }
  const state = queueDayState(entry.date, clock, logTimeMinutes)
  const closed = isHrmClosed(entry.date, clock)
  const minutes = entryMinutes(entry)
  const status = queueStatusText(
    state,
    minutesUntilRun(clock, logTimeMinutes),
    logTime,
    entry.date > clock.date ? entry.date : null,
    language,
  )
  const base = state === 'due' ? t('timesheet.retry') : t('timesheet.logNow')
  const label = props.working
    ? t('timesheet.working')
    : closed
      ? `${base} ${t('timesheet.after6Pm')}`
      : base
  return (
    <>
      <p className={state === 'due' ? 'text-sm text-warning' : 'text-sm text-muted'}>{status}</p>
      {canAct ? (
        <Button
          variant="secondary"
          size="sm"
          className="h-auto min-h-8 max-w-full self-start whitespace-normal py-1 text-left"
          isDisabled={props.working || closed || !props.canLog}
          onPress={() => {
            props.onLogNow(entry.date)
          }}
        >
          {label}
        </Button>
      ) : null}
      <TicketRows
        rows={entry.tickets.map((key, index) => ({
          key,
          minutes: minutes[index] ?? 0,
          summary: props.summaries[key] ?? null,
        }))}
        urlFor={props.urlFor}
        showSummary={false}
        pointed={props.pointed}
        onPoint={props.onPoint}
      />
    </>
  )
}

function EmptyBody({ props }: { readonly props: DayCardProps }): React.JSX.Element {
  if (props.reading) {
    return <SkeletonRows label={t('timesheet.reading')} rows={2} />
  }
  const past = props.day.date < props.clock.date
  return (
    <p className={past ? 'text-sm text-warning' : 'text-sm text-muted'}>
      {t('timesheet.nothingLogged')}
    </p>
  )
}

// Why the day is off: the holiday's name, or the leave request, said approved only once HRM approves it.
function offReason(day: LogDayView): string {
  const holiday = day.coverage?.holiday ?? null
  if (holiday !== null) {
    return holidayName(holiday)
  }
  return day.coverage?.leaveApproved === true
    ? t('timesheet.leaveApprovedInHrm')
    : t('timesheet.leaveDay')
}

function OffBody({ day }: { readonly day: LogDayView }): React.JSX.Element {
  return <p className="text-sm font-medium text-leave">{offReason(day)}</p>
}

// Half a day of leave: the day still asks for the other half, so it is a line, not the off card.
function HalfLeaveLine({ day }: { readonly day: LogDayView }): React.JSX.Element | null {
  const half = day.coverage?.halfLeave ?? null
  if (half === null || day.state === 'off') {
    return null
  }
  return (
    <p className="text-sm font-medium text-leave">
      {half === 'morning' ? t('timesheet.morningLeave') : t('timesheet.afternoonLeave')}
    </p>
  )
}

function Body({ props }: { readonly props: DayCardProps }): React.JSX.Element | null {
  switch (props.day.state) {
    case 'queued':
      return <QueuedBody props={props} />
    case 'logged':
      return <LoggedBody props={props} />
    case 'empty':
      return <EmptyBody props={props} />
    case 'off':
      return <OffBody day={props.day} />
    case 'future':
      return null
  }
}

const STATE_COLOR = {
  off: 'default',
  logged: 'success',
  queued: 'accent',
  future: 'default',
  empty: 'warning',
} as const

const HRM_TONE: Record<CellTone, string> = {
  ok: 'bg-success-soft text-success',
  miss: 'bg-danger-soft text-danger',
  wait: 'border border-dashed border-default-foreground/25 text-muted',
  off: 'text-leave',
  none: 'text-muted',
}

// Green done, red a past day still short, dashed while today or a queued day waits.
function HrmPill({ cell }: { readonly cell: MatrixCell }): React.JSX.Element {
  return (
    <p
      className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1 text-sm font-medium ${HRM_TONE[cell.tone]}`}
    >
      <span className="text-xs opacity-80">HRM</span>
      <span className="truncate">{cell.text}</span>
    </p>
  )
}

// Off days get their own leave-colored chip with an icon, apart from the grey "not yet".
const OFF_CHIP = 'bg-leave-fill/15 text-leave'
// Diagonal stripes, as calendars draw a day nobody works.
// The ! keeps the stripes over the card's own background.
const OFF_CARD =
  'border border-dashed border-leave-fill/60 bg-[image:repeating-linear-gradient(135deg,transparent_0_10px,color-mix(in_oklab,var(--leave-fill)_12%,transparent)_10px_20px)]! bg-auto!'

// The picked day: a light tint, so its text keeps its contrast (a full accent fill read as a disabled card).
// Today keeps the plain surface: its outline and Today chip already mark it.
const SELECTED_CARD = 'bg-accent-soft/40'

// Today stands out from the other days whether or not it is the picked one.
const TODAY_CARD = 'outline-2 outline-solid outline-accent -outline-offset-2'

// While a ticket is dragged: where it may go, and the day under it.
const DROP_CARD = 'outline-2 outline-dashed outline-accent/50 -outline-offset-2'
const DROP_OVER_CARD = 'bg-accent-soft! outline-2 outline-solid outline-accent -outline-offset-2'

// A press on a control or the hours bar does its own job; picking the day then would steal its focus.
const OWN_PRESS = 'button, input, textarea, select, a'

// Logged in full in both HRM and TSC, with nothing to check.
function isDone(props: DayCardProps): boolean {
  const { day, hrm = null, review } = props
  return (
    day.state === 'logged' &&
    hrm?.tone === 'ok' &&
    day.coverage?.tscState === 'read' &&
    (day.coverage.tscText ?? '').trim() !== '' &&
    !review.some((item) => item.date === day.date)
  )
}

export function DayCard(props: DayCardProps): React.JSX.Element {
  const { day, clock, language, selected, hrm = null, onDropTicket } = props
  const [dragOver, setDragOver] = useState(false)
  const dropping = onDropTicket !== undefined && dragOver
  const header = dayHeader(day.date, language)
  const today = day.date === clock.date
  const doneLine = props.compact === true && !selected && !today && isDone(props)
  // The HRM pill already says a logged day's hours.
  const label = !doneLine && hrm !== null && day.state === 'logged' ? '' : stateLabel(props)
  const pill = !doneLine && hrm !== null && hrm.tone !== 'none' && hrm.tone !== 'off' ? hrm : null
  const off = day.state === 'off'
  // On a phone an empty day says so beside its name instead of under it.
  const emptyLine = props.compact === true && day.state === 'empty' && !props.reading
  return (
    <Card
      role="group"
      aria-label={header}
      className={`card-pressable min-w-0 gap-2 p-3 ${today ? TODAY_CARD : ''} ${selected && !today ? SELECTED_CARD : ''} ${off ? OFF_CARD : ''} ${dropping ? DROP_OVER_CARD : onDropTicket !== undefined ? DROP_CARD : ''}`}
      data-off={off}
      data-drop={dropping}
      onDragOver={(event) => {
        if (onDropTicket !== undefined) {
          event.preventDefault()
          event.dataTransfer.dropEffect = 'copy'
          setDragOver(true)
        }
      }}
      onDragLeave={(event) => {
        // Moving onto something inside the card is not leaving it.
        if (!(
          event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)
        )) {
          setDragOver(false)
        }
      }}
      onDrop={(event) => {
        setDragOver(false)
        if (onDropTicket !== undefined) {
          event.preventDefault()
          onDropTicket()
        }
      }}
      onClick={(event) => {
        if (!(event.target instanceof Element) || event.target.closest(OWN_PRESS) === null) {
          props.onSelect(day.date)
        }
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          className={`cursor-pointer text-left font-semibold ${today ? 'text-accent' : ''}`}
          aria-pressed={selected}
          onClick={() => {
            props.onSelect(day.date)
          }}
        >
          {header}
        </button>
        {today ? (
          <span className="rounded bg-accent px-2 py-0.5 text-xs font-semibold text-accent-foreground">
            {t('timesheet.today')}
          </span>
        ) : null}
        {emptyLine ? (
          <span className={day.date < clock.date ? 'text-sm text-warning' : 'text-sm text-muted'}>
            {t('timesheet.nothingLogged')}
          </span>
        ) : null}
        <span className="flex-1" />
        {label === '' ? null : (
          <Chip size="sm" color={STATE_COLOR[day.state]} className={off ? OFF_CHIP : ''}>
            {off ? <CalendarXmark width={12} height={12} aria-hidden="true" /> : null}
            {label}
          </Chip>
        )}
        {day.state === 'queued' ? <QueuedMenu props={props} /> : null}
      </div>
      {pill === null ? null : <HrmPill cell={pill} />}
      <HalfLeaveLine day={day} />
      {emptyLine || doneLine ? null : <Body props={props} />}
      {props.extra ?? null}
    </Card>
  )
}

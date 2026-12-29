import { Button, buttonVariants, Spinner } from '@heroui/react'
import {
  ArrowRotateRight,
  ArrowUpRightFromSquare,
  ChevronLeft,
  ChevronRight,
} from '@gravity-ui/icons'
import { addDays, type WeekState, type WeekStep, type WeekStepId } from '@workmate/core'
import { formatClock, formatDateOnly, t, type Language } from '../i18n.js'
import { DONE_MARK } from './timesheetText.js'
import { Tip } from '../ui/Tip.js'

const WORKDAYS = 5

interface WeekNavProps {
  readonly monday: string
  readonly thisMonday: string
  readonly week: WeekState | null
  readonly language: Language
  readonly timeZone: string
  readonly reading: boolean
  readonly tscUrl: string | null
  readonly hrmUrl: string | null
  readonly onShift: (weeks: -1 | 1) => void
  readonly onReread: () => void
}

function titleFor(monday: string, thisMonday: string): string {
  if (monday === thisMonday) {
    return t('timesheet.thisWeek')
  }
  if (monday === addDays(thisMonday, -7)) {
    return t('timesheet.lastWeek')
  }
  return monday === addDays(thisMonday, 7) ? t('timesheet.nextWeek') : t('timesheet.week')
}

// The sheet or the site itself, to check what was logged; nothing until its address is in Settings.
function SiteLink({
  name,
  url,
}: {
  readonly name: string
  readonly url: string | null
}): React.JSX.Element | null {
  if (url === null) {
    return null
  }
  return (
    <Tip content={t('timesheet.openSite', { name })}>
      <a
        className={`${buttonVariants({ variant: 'secondary' })} no-underline`}
        href={url}
        target="_blank"
        rel="noopener noreferrer"
      >
        {name}
        <ArrowUpRightFromSquare aria-hidden="true" />
      </a>
    </Tip>
  )
}

// One row above the days: the week and its arrows, then how its read went and Read again.
export function WeekNav(props: WeekNavProps): React.JSX.Element {
  const { monday, language, reading, onShift } = props
  const range = `${formatDateOnly(monday, language)} - ${formatDateOnly(addDays(monday, WORKDAYS - 1), language)}`
  const noToken = props.week?.coverage?.some((day) => day.tscState === 'noToken') === true
  return (
    <div
      className="flex flex-wrap items-center justify-center gap-2 text-sm"
      data-testid="week-nav"
    >
      <Button
        isIconOnly
        variant="secondary"
        aria-label={t('timesheet.previousWeek')}
        isDisabled={reading}
        onPress={() => {
          onShift(-1)
        }}
      >
        <ChevronLeft />
      </Button>
      <span>
        <span className="font-semibold">{titleFor(monday, props.thisMonday)}</span>
        <span className="text-muted">{` - ${range}`}</span>
      </span>
      <Button
        isIconOnly
        variant="secondary"
        aria-label={t('timesheet.nextWeek2')}
        isDisabled={reading}
        onPress={() => {
          onShift(1)
        }}
      >
        <ChevronRight />
      </Button>
      <span className="ml-2 text-muted" aria-live="polite">
        <ReadStatus {...props} />
      </span>
      {noToken ? <span className="text-muted">{t('timesheet.tscNotReadYetReadAgain')}</span> : null}
      <Tip content={t('timesheet.readsTscAgainABrowserRuns')}>
        <Button
          isIconOnly
          variant="ghost"
          isDisabled={reading}
          onPress={props.onReread}
          aria-label={t('timesheet.readAgain')}
        >
          <ArrowRotateRight />
        </Button>
      </Tip>
      {/* One group, so a phone wraps them to the next line together. */}
      <span className="inline-flex gap-2 empty:hidden">
        <SiteLink name="TSC" url={props.tscUrl} />
        <SiteLink name="HRM" url={props.hrmUrl} />
      </span>
    </div>
  )
}

function stepLabel(id: WeekStepId): string {
  switch (id) {
    case 'tsc':
      return t('timesheet.tscSheet')
    case 'hrmHours':
      return t('timesheet.hrmHours')
    case 'hrmOff':
      return t('timesheet.daysOff')
    case 'hrmTasks':
      return t('timesheet.hrmTasks')
    case 'jira':
      return t('timesheet.jiraTickets')
  }
}

function StepMark({ state }: { readonly state: WeekStep['state'] }): React.JSX.Element {
  if (state === 'running') {
    return <Spinner size="sm" aria-hidden="true" />
  }
  if (state === 'done') {
    return <span className="text-success">{DONE_MARK}</span>
  }
  return state === 'failed' ? <span className="text-danger">!</span> : <span>-</span>
}

// What a week read is doing right now, one mark per part, so a slow read says what it waits for.
function ReadSteps({ steps }: { readonly steps: readonly WeekStep[] }): React.JSX.Element {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
      <span>{t('timesheet.readingTheWeekSLogs')}</span>
      {steps.map((step) => (
        <span key={step.id} className="inline-flex items-center gap-1" data-state={step.state}>
          <StepMark state={step.state} />
          {stepLabel(step.id)}
        </span>
      ))}
    </span>
  )
}

function ReadStatus({ week, reading, language, timeZone }: WeekNavProps): React.ReactNode {
  const steps = week?.steps ?? []
  if (steps.length !== 0) {
    return <ReadSteps steps={steps} />
  }
  if (reading) {
    return t('timesheet.readingTheWeekSLogs2')
  }
  if (week?.readAt != null) {
    return t('timesheet.readAt', { clock: formatClock(new Date(week.readAt), language, timeZone) })
  }
  return null
}

import { Button, Spinner } from '@heroui/react'
import { ChevronLeft, ChevronRight } from '@gravity-ui/icons'
import { addDays, type WeekState, type WeekStep, type WeekStepId } from '@workmate/core'
import { formatDateOnly, t, type Language } from '../i18n.js'
import { DONE_MARK } from './timesheetText.js'

const WORKDAYS = 5

interface WeekNavProps {
  readonly monday: string
  readonly thisMonday: string
  readonly language: Language
  readonly reading: boolean
  readonly onShift: (weeks: -1 | 1) => void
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

// The week shown and its arrows, for the top bar.
export function WeekNav(props: WeekNavProps): React.JSX.Element {
  const { monday, language, reading, onShift } = props
  const range = `${formatDateOnly(monday, language)} - ${formatDateOnly(addDays(monday, WORKDAYS - 1), language)}`
  return (
    <div className="flex shrink-0 items-center gap-1 text-sm" data-testid="week-nav">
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

interface WeekReadStatusProps {
  readonly week: WeekState | null
  readonly reading: boolean
}

// Over the days, only while the week is being read or its TSC part could not be.
export function WeekReadStatus({ week, reading }: WeekReadStatusProps): React.JSX.Element {
  const steps = week?.steps ?? []
  const noToken = week?.coverage?.some((day) => day.tscState === 'noToken') === true
  return (
    <div className="flex flex-wrap gap-x-3 text-sm text-muted empty:hidden" aria-live="polite">
      {steps.length !== 0 ? (
        <ReadSteps steps={steps} />
      ) : reading ? (
        <span>{t('timesheet.readingTheWeekSLogs2')}</span>
      ) : null}
      {noToken ? <span>{t('timesheet.tscNotReadYetReadAgain')}</span> : null}
    </div>
  )
}

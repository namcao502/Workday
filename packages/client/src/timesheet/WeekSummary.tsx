import type { DayCoverage, LogDayView } from '@workmate/core'
import { t, type Language } from '../i18n.js'
import { clockText, dayHeader } from './timesheetText.js'
import { hrmTotal, missingDays, todayNeeds, tscTotal } from './weekCells.js'

interface WeekSummaryProps {
  readonly coverage: readonly DayCoverage[]
  readonly today: string
}

// The week's column beside the days: HRM hours and TSC days so far, out of what they should be.
export function WeekSummary({ coverage, today }: WeekSummaryProps): React.JSX.Element {
  const hrm = hrmTotal(coverage, today)
  const tsc = tscTotal(coverage, today)
  return (
    <section
      aria-label={t('timesheet.matrixCaption')}
      className="order-first flex flex-wrap gap-x-4 gap-y-1 px-1 py-2 text-sm @3xl:order-none @3xl:flex-col"
    >
      <span className="text-muted">{t('timesheet.weekColumn')}</span>
      <span className="whitespace-nowrap tabular-nums">
        <span className="text-muted">HRM </span>
        <span className="text-lg font-semibold">{`${String(hrm.hours)}h`}</span>
        <span className="text-muted">{` / ${String(hrm.target)}h`}</span>
      </span>
      <span className="whitespace-nowrap tabular-nums">
        <span className="text-muted">TSC </span>
        <span className="text-lg font-semibold">{String(tsc.done)}</span>
        <span className="text-muted">{` / ${String(tsc.of)}`}</span>
      </span>
    </section>
  )
}

interface WeekNotesProps {
  readonly days: readonly LogDayView[]
  readonly today: string
  readonly language: Language
  readonly logTime: string
}

// Under the days: the past days still short, and what today still needs before the auto-log.
export function WeekNotes({ days, today, language, logTime }: WeekNotesProps): React.JSX.Element {
  const missing = missingDays(days, today, (date) => dayHeader(date, language))
  const needs = todayNeeds(days, today)
  return (
    <>
      {missing.length === 0 ? null : (
        <p className="text-sm text-danger">
          {t('timesheet.stillMissing', { days: missing.join(', ') })}
        </p>
      )}
      {needs === null ? null : (
        <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm">
          {t('timesheet.todayNeeds', { what: needs, time: clockText(logTime) })}
        </p>
      )}
    </>
  )
}

import { ArrowRotateRight } from '@gravity-ui/icons'
import { useState } from 'react'
import { getLanguage, t } from '../i18n.js'
import { ActionMenu } from '../ui/ActionMenu.js'
import { Segmented } from '../ui/Segmented.js'
import { Tip } from '../ui/Tip.js'
import { periodLabel, type HolidayPeriod } from './holidayPeriods.js'

const LOCALE = { en: 'en-US', vi: 'vi-VN' } as const

interface HolidayListProps {
  readonly periods: readonly HolidayPeriod[]
  readonly today: string // YYYY-MM-DD
  readonly onEdit: (period: HolidayPeriod) => void
  readonly onRemove: (period: HolidayPeriod, label: string) => void
  readonly onConfirm: (period: HolidayPeriod) => void
}

// A period as one year shows it: a yearly one on that year's dates.
interface YearRow {
  readonly period: HolidayPeriod
  readonly dates: readonly string[] // YYYY-MM-DD
}

function isRealDate(date: string): boolean {
  return new Date(`${date}T00:00:00Z`).toISOString().startsWith(date)
}

// This year and every year a dated holiday falls in.
function yearsOf(periods: readonly HolidayPeriod[], thisYear: string): readonly string[] {
  const dated = periods.filter((p) => !p.yearly).map((p) => (p.dates[0] ?? '').slice(0, 4))
  return [...new Set([thisYear, ...dated])].sort()
}

// The year's holidays in calendar order; Feb 29 of a yearly holiday is left out of a common year.
function rowsOf(periods: readonly HolidayPeriod[], year: string): readonly YearRow[] {
  const rows = periods.flatMap((period): readonly YearRow[] => {
    if (!period.yearly) {
      return (period.dates[0] ?? '').startsWith(year) ? [{ period, dates: period.dates }] : []
    }
    const dates = period.dates.map((date) => `${year}-${date}`).filter(isRealDate)
    return dates.length === 0 ? [] : [{ period, dates }]
  })
  return [...rows].sort((left, right) => ((left.dates[0] ?? '') < (right.dates[0] ?? '') ? -1 : 1))
}

// The year's days off, each counted once, and how many of them fall on a working day.
function totalText(rows: readonly YearRow[]): string {
  const days = [...new Set(rows.flatMap((row) => row.dates))]
  const workdays = days.filter((date) => {
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay()
    return weekday !== 0 && weekday !== 6
  })
  return t('settings.holidayYearTotal', {
    days: String(days.length),
    workdays: String(workdays.length),
  })
}

function format(date: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(LOCALE[getLanguage()], { ...options, timeZone: 'UTC' }).format(
    new Date(`${date}T00:00:00Z`),
  )
}

// "Fri 05/02": whether a holiday falls on a weekend matters.
function dayText(date: string): string {
  return `${format(date, { weekday: 'short' })} ${date.slice(8)}/${date.slice(5, 7)}`
}

function datesText(dates: readonly string[]): string {
  const first = dates[0] ?? ''
  const last = dates[dates.length - 1] ?? first
  return dates.length === 1 ? dayText(first) : `${dayText(first)} - ${dayText(last)}`
}

// The holidays of one year at a time, as a small calendar: a day tile, the name and its days, and the actions.
export function HolidayList({
  periods,
  today,
  onEdit,
  onRemove,
  onConfirm,
}: HolidayListProps): React.JSX.Element {
  const thisYear = today.slice(0, 4)
  const [picked, setPicked] = useState(thisYear)
  if (periods.length === 0) {
    return <p className="text-sm text-muted">{t('settings.noHolidays')}</p>
  }
  const years = yearsOf(periods, thisYear)
  // A year whose last holiday was removed is gone from the tabs.
  const year = years.includes(picked) ? picked : thisYear
  const rows = rowsOf(periods, year)
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented
          label={t('settings.holidayYearShown')}
          value={year}
          options={years.map((each) => ({ value: each, label: each }))}
          onChange={setPicked}
        />
        {rows.length === 0 ? null : <span className="text-sm text-muted">{totalText(rows)}</span>}
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">{t('settings.noHolidays')}</p>
      ) : (
        <ul
          aria-label={year}
          className="flex flex-col divide-y divide-separator overflow-hidden rounded-xl bg-surface-secondary"
        >
          {rows.map(({ period, dates }) => {
            const first = dates[0] ?? ''
            const last = dates[dates.length - 1] ?? first
            const label = periodLabel(period)
            const isPast = last < today
            return (
              <li
                key={first}
                aria-label={label}
                data-past={isPast ? 'true' : undefined}
                className={`flex items-center gap-3 px-3 py-2 ${isPast ? 'opacity-60' : ''}`}
              >
                <div
                  aria-hidden="true"
                  className="flex w-14 shrink-0 flex-col items-center gap-0.5 rounded-lg bg-surface py-1 leading-none shadow-surface"
                >
                  <span className="text-[10px] font-semibold uppercase text-danger">
                    {format(first, { month: 'short' })}
                  </span>
                  <span className="text-lg font-semibold">{first.slice(-2)}</span>
                </div>
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="flex min-w-0 items-center gap-1.5 text-sm font-medium">
                    <span className="truncate">{period.name}</span>
                    {period.yearly ? (
                      <Tip content={t('settings.everyYear')} className="flex shrink-0 text-muted">
                        <ArrowRotateRight width={12} height={12} aria-hidden="true" />
                        <span className="sr-only">{t('settings.everyYear')}</span>
                      </Tip>
                    ) : null}
                  </span>
                  <span className="text-xs text-muted">{datesText(dates)}</span>
                </div>
                {period.tentative ? (
                  <Tip
                    content={t('settings.tentativeHint')}
                    className="shrink-0 rounded-full bg-warning-soft px-2 py-0.5 text-xs text-warning-soft-foreground"
                  >
                    {t('settings.tentativeHoliday')}
                  </Tip>
                ) : null}
                {dates.length > 1 ? (
                  <span className="shrink-0 rounded-full bg-surface px-2 py-0.5 text-xs text-muted">
                    {t('settings.holidayDays', { count: String(dates.length) })}
                  </span>
                ) : null}
                <ActionMenu
                  size="sm"
                  label={t('settings.holidayActions', { day: label })}
                  actions={[
                    ...(period.tentative
                      ? [
                          {
                            label: t('settings.confirmHoliday'),
                            disabled: false,
                            onSelect: () => {
                              onConfirm(period)
                            },
                          },
                        ]
                      : []),
                    {
                      label: t('settings.editHoliday'),
                      disabled: false,
                      onSelect: () => {
                        onEdit(period)
                      },
                    },
                    {
                      label: t('settings.removeHoliday'),
                      disabled: false,
                      onSelect: () => {
                        onRemove(period, label)
                      },
                    },
                  ]}
                />
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

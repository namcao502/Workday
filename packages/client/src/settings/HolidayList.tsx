import { Pencil } from '@gravity-ui/icons'
import { Button, CloseButton } from '@heroui/react'
import { getLanguage, t } from '../i18n.js'
import { periodLabel, type HolidayPeriod } from './holidayPeriods.js'

const LOCALE = { en: 'en-US', vi: 'vi-VN' } as const
// A yearly "MM-DD" gets a real date only for its month name.
const ANY_YEAR = '2024-'

interface HolidayListProps {
  readonly periods: readonly HolidayPeriod[]
  readonly today: string // YYYY-MM-DD
  readonly editingKey: string | null // the first day of the period in the form
  readonly onEdit: (period: HolidayPeriod) => void
  readonly onRemove: (period: HolidayPeriod, label: string) => void
}

interface Group {
  readonly title: string
  readonly periods: readonly HolidayPeriod[]
}

// Yearly holidays first, then the dated ones by year.
function groupsOf(periods: readonly HolidayPeriod[]): readonly Group[] {
  const yearly = periods.filter((period) => period.yearly)
  const years = [
    ...new Set(periods.filter((p) => !p.yearly).map((p) => (p.dates[0] ?? '').slice(0, 4))),
  ]
  return [
    ...(yearly.length === 0 ? [] : [{ title: t('settings.everyYear'), periods: yearly }]),
    ...years.sort().map((year) => ({
      title: year,
      periods: periods.filter((p) => !p.yearly && (p.dates[0] ?? '').startsWith(year)),
    })),
  ]
}

function utcDate(date: string): Date {
  return new Date(`${date.length === 5 ? ANY_YEAR + date : date}T00:00:00Z`)
}

function format(date: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(LOCALE[getLanguage()], { ...options, timeZone: 'UTC' }).format(
    utcDate(date),
  )
}

function dayMonth(date: string): string {
  return `${date.slice(-2)}/${date.slice(-5, -3)}`
}

// "Fri 05/02" for a dated day: whether it falls on a weekend matters; a yearly day moves, so it has none.
function dayText(date: string): string {
  const day = dayMonth(date)
  return date.length === 5 ? day : `${format(date, { weekday: 'short' })} ${day}`
}

function datesText(period: HolidayPeriod): string {
  const first = period.dates[0] ?? ''
  const last = period.dates[period.dates.length - 1] ?? first
  return period.dates.length === 1 ? dayText(first) : `${dayText(first)} - ${dayText(last)}`
}

// The holidays as a small calendar: a day tile, the name and its days, and the actions.
export function HolidayList({
  periods,
  today,
  editingKey,
  onEdit,
  onRemove,
}: HolidayListProps): React.JSX.Element {
  if (periods.length === 0) {
    return <p className="text-sm text-muted">{t('settings.noHolidays')}</p>
  }
  return (
    <div className="flex flex-col gap-4">
      {groupsOf(periods).map((group) => (
        <section key={group.title} className="flex flex-col gap-1.5">
          <h3 className="text-xs font-semibold tracking-wide text-muted">{group.title}</h3>
          <ul
            aria-label={group.title}
            className="flex flex-col divide-y divide-separator overflow-hidden rounded-xl bg-surface-secondary"
          >
            {group.periods.map((period) => {
              const first = period.dates[0] ?? ''
              const last = period.dates[period.dates.length - 1] ?? first
              const label = periodLabel(period)
              const isPast = !period.yearly && last < today
              const isEdited = editingKey === first
              return (
                <li
                  key={first}
                  aria-label={label}
                  data-past={isPast ? 'true' : undefined}
                  className={`flex items-center gap-3 px-3 py-2 ${isEdited ? 'bg-accent-soft' : ''} ${isPast ? 'opacity-60' : ''}`}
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
                    <span className="truncate text-sm font-medium">{period.name}</span>
                    <span className="text-xs text-muted">{datesText(period)}</span>
                  </div>
                  {period.dates.length > 1 ? (
                    <span className="shrink-0 rounded-full bg-surface px-2 py-0.5 text-xs text-muted">
                      {t('settings.holidayDays', { count: String(period.dates.length) })}
                    </span>
                  ) : null}
                  <Button
                    isIconOnly
                    size="sm"
                    variant="ghost"
                    aria-label={t('settings.editHoliday', { day: label })}
                    onPress={() => {
                      onEdit(period)
                    }}
                  >
                    <Pencil width={14} height={14} aria-hidden="true" />
                  </Button>
                  <CloseButton
                    className="hover:bg-danger hover:text-danger-foreground"
                    aria-label={t('settings.removeHoliday', { day: label })}
                    onPress={() => {
                      onRemove(period, label)
                    }}
                  />
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}

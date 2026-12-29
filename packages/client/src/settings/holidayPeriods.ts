import { addDays, type Holiday } from '@workmate/core'
import { t } from '../i18n.js'

// One holiday as the settings show it: consecutive days under one name, such as the five days of Tet.
// The config keeps one entry per day, so the week and the reminder need no change.
export interface HolidayPeriod {
  readonly name: string // as shown: a built-in yearly day reads in the app language
  readonly rawName: string | null // as saved
  readonly dates: readonly string[] // "MM-DD" or "YYYY-MM-DD", in order
  readonly yearly: boolean
  readonly tentative: boolean // any day still to be confirmed against the official calendar
}

// A yearly "MM-DD" is stepped in a leap year, so 02-28 is followed by 02-29.
const LEAP_YEAR = '2024-'

function nextDay(date: string): string {
  return date.length === 5 ? addDays(LEAP_YEAR + date, 1).slice(5) : addDays(date, 1)
}

// The list comes sorted from normalizeHolidays: yearly entries first, then by date.
export function holidayPeriods(
  holidays: readonly Holiday[],
  nameOf: (holiday: Holiday) => string,
): readonly HolidayPeriod[] {
  return holidays.reduce<readonly HolidayPeriod[]>((periods, holiday) => {
    const name = nameOf(holiday)
    const last = periods[periods.length - 1]
    const lastDate = last?.dates[last.dates.length - 1]
    if (last !== undefined && lastDate !== undefined && last.name === name) {
      if (nextDay(lastDate) === holiday.date) {
        const merged = {
          ...last,
          dates: [...last.dates, holiday.date],
          tentative: last.tentative || holiday.tentative === true,
        }
        return [...periods.slice(0, -1), merged]
      }
    }
    const period: HolidayPeriod = {
      name,
      rawName: holiday.name,
      dates: [holiday.date],
      yearly: holiday.date.length === 5,
      tentative: holiday.tentative === true,
    }
    return [...periods, period]
  }, [])
}

// Every day from the first to the last, both included; none when the last comes first.
export function datesFromTo(first: string, last: string): readonly string[] {
  const dates: string[] = []
  for (let date = first; date <= last; date = addDays(date, 1)) {
    dates.push(date)
  }
  return dates
}

// "04-30" -> "30/04 every year"; "2027-02-08" -> "08/02/2027".
export function holidayDateLabel(date: string): string {
  const [first, second, third] = date.split('-')
  return third === undefined
    ? t('settings.yearlyHoliday', { day: `${second ?? ''}/${first ?? ''}` })
    : `${third}/${second ?? ''}/${first ?? ''}`
}

function dayMonth(date: string): string {
  const parts = date.split('-')
  const day = parts[parts.length - 1] ?? ''
  const month = parts[parts.length - 2] ?? ''
  return parts.length === 2 ? `${day}/${month}` : `${day}/${month}/${parts[0] ?? ''}`
}

// The days of a holiday: one reads as its date, several as the first and last and how many.
export function holidayDatesLabel(dates: readonly string[]): string {
  const first = dates[0] ?? ''
  const last = dates[dates.length - 1] ?? first
  if (dates.length === 1) {
    return holidayDateLabel(first)
  }
  const range = { from: dayMonth(first), to: dayMonth(last), count: String(dates.length) }
  return t(first.length === 5 ? 'settings.holidayRangeYearly' : 'settings.holidayRange', range)
}

export function periodLabel(period: HolidayPeriod): string {
  return `${period.name} - ${holidayDatesLabel(period.dates)}`
}

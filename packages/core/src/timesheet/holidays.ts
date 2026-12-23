import { addDays, weekdayOf } from '../zonedDate.js'

// date: "MM-DD" repeats yearly, "YYYY-MM-DD" is one day; lunar and make-up days move, so they are added as dates.
export interface Holiday {
  readonly date: string
  readonly name: string | null // null: the client names the built-in ones in the app language
  // A day filled in ahead whose official date is not out yet (Tet, make-up days); confirmed by hand.
  readonly tentative?: boolean
}

export const DEFAULT_HOLIDAYS: readonly Holiday[] = [
  '01-01',
  '04-30',
  '05-01',
  '09-02',
  '11-24',
].map((date) => ({ date, name: null }))

const ENTRY_PATTERN = /^(?:(\d{4})-)?(\d{2})-(\d{2})$/
const LEAP_YEAR = 2024 // lets "02-29" through as a yearly entry
const NAME_MAX = 60

export function isHolidayEntry(text: string): boolean {
  const match = ENTRY_PATTERN.exec(text)
  if (match === null) {
    return false
  }
  const year = match[1] === undefined ? LEAP_YEAR : Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

function cleanName(name: string | null): string | null {
  const trimmed = (name ?? '').trim().slice(0, NAME_MAX)
  return trimmed === '' ? null : trimmed
}

// Valid dates only, each once (the later entry wins), yearly ones first, then by date.
export function normalizeHolidays(entries: readonly Holiday[]): readonly Holiday[] {
  const byDate = new Map<string, Holiday>()
  for (const entry of entries) {
    const date = entry.date.trim()
    if (isHolidayEntry(date)) {
      const name = cleanName(entry.name)
      byDate.set(date, entry.tentative === true ? { date, name, tentative: true } : { date, name })
    }
  }
  return [...byDate.values()].sort((left, right) => {
    if (left.date.length !== right.date.length) {
      return left.date.length - right.date.length
    }
    return left.date < right.date ? -1 : left.date > right.date ? 1 : 0
  })
}

// date is "YYYY-MM-DD"; a one-off entry wins over a yearly one on the same day.
export function holidayOn(date: string, holidays: readonly Holiday[]): Holiday | null {
  const monthDay = date.slice(5)
  return (
    holidays.find((entry) => entry.date === date) ??
    holidays.find((entry) => entry.date === monthDay) ??
    null
  )
}

function isWorkday(date: string, holidays: readonly Holiday[]): boolean {
  const weekday = weekdayOf(date)
  return weekday !== 0 && weekday !== 6 && holidayOn(date, holidays) === null
}

// A month of days at most, so a mistyped end date cannot log a whole year off.
export const MAX_OFF_DAYS = 31

// The working days from start to end, inclusive: no Saturday, Sunday or configured holiday.
export function workdaysBetween(
  start: string,
  end: string,
  holidays: readonly Holiday[],
): readonly string[] {
  const days: string[] = []
  for (
    let date = start, count = 0;
    date <= end && count < MAX_OFF_DAYS;
    date = addDays(date, 1), count += 1
  ) {
    if (isWorkday(date, holidays)) {
      days.push(date)
    }
  }
  return days
}

const MAX_COUNTED_DAYS = 366

// The working days after start, up to and including end: 0 on the day itself.
export function workdaysAfter(start: string, end: string, holidays: readonly Holiday[]): number {
  let days = 0
  for (
    let date = addDays(start, 1), count = 0;
    date <= end && count < MAX_COUNTED_DAYS;
    date = addDays(date, 1), count += 1
  ) {
    days += isWorkday(date, holidays) ? 1 : 0
  }
  return days
}

import { lunarToSolar } from '../lunar.js'
import { addDays, weekdayOf } from '../zonedDate.js'

// Gio To Hung Vuong: the 10th of the 3rd lunar month.
export function hungKingsDate(year: number): string | null {
  return lunarToSolar({ day: 10, month: 3, year, leap: false })
}

export type HolidayPresetId =
  'newYear' | 'tet' | 'tetLong' | 'hungKings' | 'reunification' | 'labour' | 'national' | 'culture'

// One public holiday the settings offer to add: "MM-DD" every year, or the dates of a lunar one that year.
export interface HolidayPreset {
  readonly id: HolidayPresetId
  readonly dates: readonly string[]
}

// Tet is five days off by law: the last day of the lunar year and the first four of the new one.
const TET_FIRST_OFFSET = -1
const TET_DAYS_OFF = 5
const SATURDAY = 6
const SUNDAY = 0

function isWeekend(date: string): boolean {
  const weekday = weekdayOf(date)
  return weekday === SATURDAY || weekday === SUNDAY
}

function tetDays(year: number): readonly string[] | null {
  const tet = lunarToSolar({ day: 1, month: 1, year, leap: false })
  if (tet === null) {
    return null
  }
  return Array.from({ length: TET_DAYS_OFF }, (_, index) => addDays(tet, TET_FIRST_OFFSET + index))
}

// One step out from the block: the weekend next to it, or a lone working day and the weekend beyond it (the
// "bridge" the government usually grants, made up on a later Saturday).
function stretchBy(edge: string, step: 1 | -1): readonly string[] {
  const next = addDays(edge, step)
  if (isWeekend(next)) {
    return [next, ...stretchBy(next, step)]
  }
  const beyond = addDays(next, step)
  return isWeekend(beyond) ? [next, beyond, ...stretchBy(beyond, step)] : []
}

// The suggested break: Tet's five days with the weekends and bridge days on both sides.
function tetLongDays(days: readonly string[]): readonly string[] {
  const first = days[0] ?? ''
  const last = days[days.length - 1] ?? first
  return [...stretchBy(first, -1).toReversed(), ...days, ...stretchBy(last, 1)]
}

// Vietnam's public holidays for the year, in calendar order; a lunar one past the tables is left out.
export function holidayPresets(year: number): readonly HolidayPreset[] {
  const tet = tetDays(year)
  const hungKings = hungKingsDate(year)
  const tetLong = tet === null ? null : tetLongDays(tet)
  const lunar: readonly HolidayPreset[] = [
    ...(tet === null ? [] : [{ id: 'tet' as const, dates: tet }]),
    ...(tet === null || tetLong === null || tetLong.length === tet.length
      ? []
      : [{ id: 'tetLong' as const, dates: tetLong }]),
    ...(hungKings === null ? [] : [{ id: 'hungKings' as const, dates: [hungKings] }]),
  ]
  return [
    { id: 'newYear', dates: ['01-01'] },
    ...lunar,
    { id: 'reunification', dates: ['04-30'] },
    { id: 'labour', dates: ['05-01'] },
    { id: 'national', dates: ['09-02'] },
    { id: 'culture', dates: ['11-24'] },
  ]
}

// A year's dated holidays, for filling the list ahead: the ones the government announces each year are
// tentative, to be confirmed by hand once the official calendar is out.
export interface PlannedHoliday {
  readonly kind: 'tet' | 'hungKings' | 'nationalExtra' | 'makeUp'
  readonly of: HolidayPresetId | null // the holiday a make-up day stands in for
  readonly dates: readonly string[]
  readonly tentative: boolean
}

const FIXED: readonly { readonly id: HolidayPresetId; readonly monthDay: string }[] = [
  { id: 'newYear', monthDay: '01-01' },
  { id: 'reunification', monthDay: '04-30' },
  { id: 'labour', monthDay: '05-01' },
  { id: 'national', monthDay: '09-02' },
  { id: 'culture', monthDay: '11-24' },
]

// National Day is two days: Sep 2 and one next to it, the one that joins a weekend when there is one.
function nationalExtraDay(year: number): string {
  const before = `${String(year)}-09-01`
  const after = `${String(year)}-09-03`
  const candidates = [before, after].filter((date) => !isWeekend(date))
  const joining = candidates.find((date) => isWeekend(addDays(date, date === before ? -1 : 1)))
  return joining ?? candidates[0] ?? before
}

// A holiday on a Saturday or Sunday is made up on the next working day that is not a holiday already.
function makeUpDays(
  holidays: readonly { readonly id: HolidayPresetId; readonly date: string }[],
  taken: ReadonlySet<string>,
): readonly PlannedHoliday[] {
  const used = new Set(taken)
  return holidays
    .filter((holiday) => isWeekend(holiday.date))
    .map((holiday) => {
      let day = addDays(holiday.date, 1)
      while (isWeekend(day) || used.has(day)) {
        day = addDays(day, 1)
      }
      used.add(day)
      return { kind: 'makeUp' as const, of: holiday.id, dates: [day], tentative: true }
    })
}

export function holidayPlan(year: number): readonly PlannedHoliday[] {
  const presets = holidayPresets(year)
  const tet =
    presets.find((preset) => preset.id === 'tetLong') ??
    presets.find((preset) => preset.id === 'tet')
  const hungKings = hungKingsDate(year)
  const extra = nationalExtraDay(year)
  const fixed = FIXED.map((holiday) => ({
    id: holiday.id,
    date: `${String(year)}-${holiday.monthDay}`,
  }))
  const days = [
    ...fixed,
    ...(hungKings === null ? [] : [{ id: 'hungKings' as const, date: hungKings }]),
  ].sort((left, right) => (left.date < right.date ? -1 : 1))
  const taken = new Set([...(tet?.dates ?? []), ...days.map((day) => day.date), extra])
  const planned: readonly PlannedHoliday[] = [
    ...(tet === undefined
      ? []
      : [{ kind: 'tet' as const, of: null, dates: tet.dates, tentative: true }]),
    ...(hungKings === null
      ? []
      : [{ kind: 'hungKings' as const, of: null, dates: [hungKings], tentative: false }]),
    { kind: 'nationalExtra', of: null, dates: [extra], tentative: true },
    ...makeUpDays(days, taken),
  ]
  return [...planned].sort((left, right) =>
    (left.dates[0] ?? '') < (right.dates[0] ?? '') ? -1 : 1,
  )
}

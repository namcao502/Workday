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

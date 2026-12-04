import { describe, expect, it } from 'vitest'
import {
  DEFAULT_HOLIDAYS,
  holidayOn,
  isHolidayEntry,
  MAX_OFF_DAYS,
  normalizeHolidays,
  workdaysBetween,
} from './holidays.js'

describe('holidays', () => {
  it('accepts yearly and one-off entries, and rejects impossible dates', () => {
    expect(isHolidayEntry('04-30')).toBe(true)
    expect(isHolidayEntry('02-29')).toBe(true)
    expect(isHolidayEntry('2027-02-08')).toBe(true)
    expect(isHolidayEntry('2027-02-29')).toBe(false)
    expect(isHolidayEntry('13-01')).toBe(false)
    expect(isHolidayEntry('4-30')).toBe(false)
  })

  it('finds a yearly entry in any year and a one-off only on its day, the one-off first', () => {
    expect(holidayOn('2027-04-30', DEFAULT_HOLIDAYS)).toEqual({ date: '04-30', name: null })
    expect(holidayOn('2027-09-03', DEFAULT_HOLIDAYS)).toBeNull()
    const list = [
      { date: '02-08', name: 'Yearly' },
      { date: '2027-02-08', name: 'Tet' },
    ]
    expect(holidayOn('2027-02-08', list)?.name).toBe('Tet')
    expect(holidayOn('2028-02-08', list)?.name).toBe('Yearly')
  })

  it('normalizes: trims, drops bad dates, keeps the later of a repeat, blanks an empty name', () => {
    expect(
      normalizeHolidays([
        { date: ' 09-02', name: 'A' },
        { date: '2027-02-08', name: ' Tet ' },
        { date: 'x', name: null },
        { date: '09-02', name: '  ' },
        { date: '01-01', name: null },
      ]),
    ).toEqual([
      { date: '01-01', name: null },
      { date: '09-02', name: null },
      { date: '2027-02-08', name: 'Tet' },
    ])
  })
})

describe('workdaysBetween', () => {
  it('lists the weekdays from start to end, leaving out weekends and holidays', () => {
    // Mon 2026-12-28 .. Fri 2027-01-08; Jan 1 is a holiday, Jan 2-3 a weekend.
    expect(workdaysBetween('2026-12-28', '2027-01-08', DEFAULT_HOLIDAYS)).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-04',
      '2027-01-05',
      '2027-01-06',
      '2027-01-07',
      '2027-01-08',
    ])
  })

  it('is one day for a weekday picked alone, and nothing for an end before the start', () => {
    expect(workdaysBetween('2026-12-03', '2026-12-03', [])).toEqual(['2026-12-03'])
    expect(workdaysBetween('2026-12-05', '2026-12-05', [])).toEqual([])
    expect(workdaysBetween('2026-12-10', '2026-12-03', [])).toEqual([])
  })

  it('stops at a month of days, so a typo in the year does not log a year off', () => {
    expect(workdaysBetween('2026-12-01', '2027-12-01', []).length).toBeLessThanOrEqual(MAX_OFF_DAYS)
  })
})

describe('tentative holidays', () => {
  it('keep the mark through normalizing, and a later entry for the day decides it', () => {
    expect(
      normalizeHolidays([
        { date: '2028-01-25', name: 'Tet', tentative: true },
        { date: '2028-01-26', name: 'Tet', tentative: true },
        { date: '2028-01-26', name: 'Tet' },
      ]),
    ).toEqual([
      { date: '2028-01-25', name: 'Tet', tentative: true },
      { date: '2028-01-26', name: 'Tet' },
    ])
  })
})

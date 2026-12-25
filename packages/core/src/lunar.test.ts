import { describe, expect, it } from 'vitest'
import { lunarToSolar, solarToLunar } from './lunar.js'

describe('lunar calendar', () => {
  // 2030 differs from the Chinese calendar, which has Tet on Feb 3.
  it.each([
    [2024, '2024-02-10', '2024-09-17'],
    [2026, '2026-02-17', '2026-09-25'],
    [2028, '2028-01-26', '2028-10-03'],
    [2030, '2030-02-02', '2030-09-12'],
    [2045, '2045-02-17', '2045-09-25'],
    [2060, '2060-02-02', '2060-09-09'],
  ])('finds Tet and Mid-Autumn of %i', (year, tet, midAutumn) => {
    expect(lunarToSolar({ day: 1, month: 1, year, leap: false })).toBe(tet)
    expect(lunarToSolar({ day: 15, month: 8, year, leap: false })).toBe(midAutumn)
  })

  it('turns a date into its lunar day, month and year', () => {
    expect(solarToLunar('2027-02-05')).toEqual({ day: 29, month: 12, year: 2026, leap: false })
    expect(solarToLunar('2027-02-06')).toEqual({ day: 1, month: 1, year: 2027, leap: false })
    expect(solarToLunar('2027-04-16')).toEqual({ day: 10, month: 3, year: 2027, leap: false })
  })

  it('knows a leap month: 2023 had two second months', () => {
    expect(solarToLunar('2023-02-20')).toEqual({ day: 1, month: 2, year: 2023, leap: false })
    expect(solarToLunar('2023-03-22')).toEqual({ day: 1, month: 2, year: 2023, leap: true })
    expect(lunarToSolar({ day: 1, month: 2, year: 2023, leap: true })).toBe('2023-03-22')
    // Hung Kings day 2023 fell after the leap month.
    expect(lunarToSolar({ day: 10, month: 3, year: 2023, leap: false })).toBe('2023-04-29')
  })

  it('has no date for a leap month the year does not have', () => {
    expect(lunarToSolar({ day: 1, month: 5, year: 2023, leap: true })).toBeNull()
  })
})

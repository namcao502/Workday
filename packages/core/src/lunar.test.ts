import { describe, expect, it } from 'vitest'
import { lunarToSolar, solarToLunar } from './lunar.js'
import { midAutumnDate, tetDate } from './season.js'

describe('lunar calendar', () => {
  it('reproduces the Tet and Mid-Autumn tables of the season pictures for every year they hold', () => {
    for (let year = 2024; year <= 2060; year += 1) {
      expect(lunarToSolar({ day: 1, month: 1, year, leap: false })).toBe(tetDate(year))
      expect(lunarToSolar({ day: 15, month: 8, year, leap: false })).toBe(midAutumnDate(year))
    }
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

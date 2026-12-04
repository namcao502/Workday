import { describe, expect, it } from 'vitest'
import { holidayPresets, hungKingsDate } from './holidayPresets.js'

describe('holidayPresets', () => {
  it('Hung Kings day is the 10th of the 3rd lunar month', () => {
    expect(hungKingsDate(2024)).toBe('2024-04-18')
    expect(hungKingsDate(2025)).toBe('2025-04-07')
    expect(hungKingsDate(2026)).toBe('2026-04-26')
    expect(hungKingsDate(2023)).toBe('2023-04-29')
    // Computed, not looked up: a year past the old tables has one too.
    expect(hungKingsDate(2070)).toMatch(/^2070-04-/)
  })

  it('offers the public holidays of the year: the lunar ones as dates, the others every year', () => {
    expect(holidayPresets(2027)).toEqual([
      { id: 'newYear', dates: ['01-01'] },
      // The last day of the lunar year and the first four of the new one: five days.
      { id: 'tet', dates: ['2027-02-05', '2027-02-06', '2027-02-07', '2027-02-08', '2027-02-09'] },
      { id: 'hungKings', dates: ['2027-04-16'] },
      { id: 'reunification', dates: ['04-30'] },
      { id: 'labour', dates: ['05-01'] },
      { id: 'national', dates: ['09-02'] },
      { id: 'culture', dates: ['11-24'] },
    ])
  })

  it('also suggests Tet stretched to the weekends around it, bridging one working day, when that is longer', () => {
    const long = (year: number): readonly string[] | undefined =>
      holidayPresets(year).find((preset) => preset.id === 'tetLong')?.dates
    // The holidays as announced: Sat Jan 25 to Sun Feb 2 2025 (Mon Jan 27 bridged), Sat Feb 14 to Sun Feb 22 2026.
    expect([long(2025)?.[0], long(2025)?.at(-1), long(2025)?.length]).toEqual([
      '2025-01-25',
      '2025-02-02',
      9,
    ])
    expect([long(2026)?.[0], long(2026)?.at(-1), long(2026)?.length]).toEqual([
      '2026-02-14',
      '2026-02-22',
      9,
    ])
    // 2027's five days already hold the weekend: nothing longer to suggest.
    expect(long(2027)).toBeUndefined()
  })
})

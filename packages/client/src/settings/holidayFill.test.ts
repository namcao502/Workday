import { expect, it } from 'vitest'
import { holidaysThrough } from './holidayFill.js'

it('fills the years ahead: yearly days unnamed, the lunar and make-up days of each year named, the announced ones tentative', () => {
  const added = holidaysThrough(2026, 2027, [{ date: '04-30', name: null }])
  // What the list already has stays as it is.
  expect(added.filter((holiday) => holiday.date === '04-30')).toEqual([])
  expect(added.filter((holiday) => holiday.date.length === 5)).toEqual([
    { date: '01-01', name: null },
    { date: '05-01', name: null },
    { date: '09-02', name: null },
    { date: '11-24', name: null },
  ])
  const byDate = new Map(added.map((holiday) => [holiday.date, holiday]))
  expect(byDate.get('2026-02-14')).toEqual({
    date: '2026-02-14',
    name: 'Lunar New Year',
    tentative: true,
  })
  expect(byDate.get('2026-04-26')).toEqual({ date: '2026-04-26', name: 'Hung Kings Commemoration' })
  expect(byDate.get('2026-04-27')).toEqual({
    date: '2026-04-27',
    name: 'Make-up day for Hung Kings Commemoration',
    tentative: true,
  })
  expect(byDate.get('2027-05-03')).toEqual({
    date: '2027-05-03',
    name: 'Make-up day for International Labour Day',
    tentative: true,
  })
  expect(byDate.get('2027-09-03')).toEqual({
    date: '2027-09-03',
    name: 'National Day (second day)',
    tentative: true,
  })
  expect(added.some((holiday) => holiday.date.startsWith('2028'))).toBe(false)
})

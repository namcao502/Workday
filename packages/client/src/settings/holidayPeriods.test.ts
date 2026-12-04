import { expect, it } from 'vitest'
import { datesFromTo, holidayPeriods } from './holidayPeriods.js'

const nameOf = (holiday: { readonly date: string; readonly name: string | null }): string =>
  holiday.name ?? `built-in ${holiday.date}`

it('joins consecutive days of one name into a period, one-off and yearly alike', () => {
  const periods = holidayPeriods(
    [
      { date: '04-30', name: null },
      { date: '05-01', name: null },
      { date: '09-01', name: 'National' },
      { date: '09-02', name: 'National' },
      { date: '2027-02-05', name: 'Tet' },
      { date: '2027-02-06', name: 'Tet' },
      { date: '2027-02-07', name: 'Tet' },
      { date: '2027-02-09', name: 'Tet' },
    ],
    nameOf,
  )
  expect(periods.map((period) => [period.name, period.dates.join(',')])).toEqual([
    ['built-in 04-30', '04-30'],
    ['built-in 05-01', '05-01'],
    ['National', '09-01,09-02'],
    ['Tet', '2027-02-05,2027-02-06,2027-02-07'],
    ['Tet', '2027-02-09'],
  ])
  expect(periods[2]?.yearly).toBe(true)
  expect(periods[3]?.yearly).toBe(false)
})

it('lists every day from the first to the last, across a month end, and none when the end comes first', () => {
  expect(datesFromTo('2027-01-30', '2027-02-02')).toEqual([
    '2027-01-30',
    '2027-01-31',
    '2027-02-01',
    '2027-02-02',
  ])
  expect(datesFromTo('2027-02-02', '2027-02-02')).toEqual(['2027-02-02'])
  expect(datesFromTo('2027-02-03', '2027-02-02')).toEqual([])
})

import type { SettingsView } from '@workday/core'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { holidayDateLabel, HolidaysSection } from './HolidaysSection.js'
import { jsonResponse, renderWithQuery, sentJson, settingsView, stubFetch } from '../testSupport.js'
import { clearUndo } from '../ui/undo.js'
import { UndoHost } from '../ui/UndoHost.js'

const LIST = [
  { date: '04-30', name: null },
  { date: '2027-02-08', name: 'Tet' },
]

function withHolidays(): SettingsView {
  const view = settingsView()
  return { ...view, config: { ...view.config, holidays: LIST } }
}

afterEach(() => {
  act(() => {
    clearUndo()
  })
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

// The holiday list to add from: a public holiday of the chosen year, or Custom for typed dates.
function pickHoliday(name: string): void {
  fireEvent.click(screen.getByRole('button', { name: /Holiday to add/ }))
  fireEvent.click(screen.getByRole('option', { name }))
}

it('labels a yearly date and a one-off date', () => {
  expect(holidayDateLabel('04-30')).toBe('30/04 every year')
  expect(holidayDateLabel('2027-02-08')).toBe('08/02/2027')
})

it('shows each holiday by name and removing one saves the rest', async () => {
  const fetchMock = stubFetch(() => jsonResponse(settingsView()))
  renderWithQuery(<HolidaysSection settings={withHolidays()} />)
  expect(
    screen.getByRole('listitem', { name: 'Reunification Day - 30/04 every year' }),
  ).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Remove Tet - 08/02/2027' }))

  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalled()
  })
  expect(sentJson(fetchMock)).toEqual({ holidays: [{ date: '04-30', name: null }] })
})

it('adds the picked date with its name, as month-day when every year is on', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2027-02-09T03:00:00Z'))
  const fetchMock = stubFetch(() => jsonResponse(settingsView()))
  renderWithQuery(<HolidaysSection settings={withHolidays()} />)
  pickHoliday('Custom')

  fireEvent.change(screen.getByRole('textbox', { name: 'Name (optional)' }), {
    target: { value: 'Tet day 2' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Add' }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
  expect(sentJson(fetchMock)).toEqual({
    holidays: [...LIST, { date: '2027-02-09', name: 'Tet day 2' }],
  })

  pickHoliday('Custom')
  fireEvent.click(screen.getByRole('switch', { name: 'Every year' }))
  fireEvent.click(screen.getByRole('button', { name: 'Add' }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
  expect(JSON.parse(fetchMock.mock.calls[1]?.[1]?.body as string)).toEqual({
    holidays: [
      { date: '02-09', name: null },
      { date: '04-30', name: null },
      { date: '2027-02-08', name: 'Tet' },
      { date: '2027-02-09', name: 'Tet day 2' },
    ],
  })
})

const TET = [
  { date: '2027-02-05', name: 'Tet' },
  { date: '2027-02-06', name: 'Tet' },
  { date: '2027-02-07', name: 'Tet' },
]

function withTet(): SettingsView {
  const view = settingsView()
  return { ...view, config: { ...view.config, holidays: [{ date: '04-30', name: null }, ...TET] } }
}

// Moves the day of a date field by presses of the arrow keys, as the typed segments take them.
function stepDay(field: string, presses: number): void {
  const group = screen.getByRole('group', { name: field })
  const day = within(group).getByRole('spinbutton', { name: /day/i })
  for (let press = 0; press < presses; press += 1) {
    fireEvent.keyDown(day, { key: 'ArrowUp' })
  }
}

it('a holiday of several days shows as one period, and removing it removes every day, with an undo', async () => {
  const fetchMock = stubFetch(() => jsonResponse(settingsView()))
  renderWithQuery(
    <>
      <HolidaysSection settings={withTet()} />
      <UndoHost />
    </>,
  )
  const label = 'Tet - 05/02/2027 to 07/02/2027 (3 days)'
  expect(screen.getByRole('listitem', { name: label })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: `Remove ${label}` }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalled()
  })
  expect(sentJson(fetchMock)).toEqual({ holidays: [{ date: '04-30', name: null }] })
  expect(screen.getByText(`Removed ${label}`)).toBeInTheDocument()
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await Promise.resolve()
  })
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
  expect(JSON.parse(fetchMock.mock.calls[1]?.[1]?.body as string)).toEqual({
    holidays: [{ date: '04-30', name: null }, ...TET],
  })
  expect(screen.getByRole('listitem', { name: label })).toBeInTheDocument()
})

it('adds a public holiday from the list, with its lunar dates for the chosen year', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-04T03:00:00Z'))
  const fetchMock = stubFetch(() => jsonResponse(settingsView()))
  renderWithQuery(<HolidaysSection settings={withHolidays()} />)
  fireEvent.click(screen.getByRole('radio', { name: '2027' }))
  pickHoliday('Lunar New Year')
  // No typing for a listed holiday: its days are shown, not edited.
  expect(screen.queryByRole('textbox', { name: 'Name (optional)' })).toBeNull()
  expect(screen.getByText('05/02/2027 to 09/02/2027 (5 days)')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Add' }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalled()
  })
  const tet = ['2027-02-05', '2027-02-06', '2027-02-07', '2027-02-08', '2027-02-09']
  // One entry a day: the listed "Tet" day of Feb 8 takes the new name.
  expect(sentJson(fetchMock)).toEqual({
    holidays: [
      { date: '04-30', name: null },
      ...tet.map((date) => ({ date, name: 'Lunar New Year' })),
    ],
  })
})

it('a listed holiday already in the list cannot be added twice', () => {
  stubFetch(() => jsonResponse(settingsView()))
  renderWithQuery(<HolidaysSection settings={withHolidays()} />)
  fireEvent.click(screen.getByRole('button', { name: /Holiday to add/ }))
  expect(screen.getByRole('option', { name: /Reunification Day/ })).toHaveAttribute(
    'aria-disabled',
    'true',
  )
})

it('adds every day from the first date to the last', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2027-09-01T03:00:00Z'))
  const fetchMock = stubFetch(() => jsonResponse(settingsView()))
  renderWithQuery(<HolidaysSection settings={withTet()} />)
  pickHoliday('Custom')
  stepDay('To', 2)
  fireEvent.change(screen.getByRole('textbox', { name: 'Name (optional)' }), {
    target: { value: 'National Day' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Add' }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalled()
  })
  expect(sentJson(fetchMock)).toEqual({
    holidays: [
      { date: '04-30', name: null },
      ...TET,
      { date: '2027-09-01', name: 'National Day' },
      { date: '2027-09-02', name: 'National Day' },
      { date: '2027-09-03', name: 'National Day' },
    ],
  })
})

it('editing a period loads it into the form, and saving replaces its days', async () => {
  const fetchMock = stubFetch(() => jsonResponse(settingsView()))
  renderWithQuery(<HolidaysSection settings={withTet()} />)
  fireEvent.click(
    screen.getByRole('button', { name: 'Edit Tet - 05/02/2027 to 07/02/2027 (3 days)' }),
  )
  const name = screen.getByRole('textbox', { name: 'Name (optional)' })
  expect(name).toHaveValue('Tet')
  fireEvent.change(name, { target: { value: 'Lunar New Year' } })
  stepDay('To', 1)
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalled()
  })
  expect(sentJson(fetchMock)).toEqual({
    holidays: [
      { date: '04-30', name: null },
      { date: '2027-02-05', name: 'Lunar New Year' },
      { date: '2027-02-06', name: 'Lunar New Year' },
      { date: '2027-02-07', name: 'Lunar New Year' },
      { date: '2027-02-08', name: 'Lunar New Year' },
    ],
  })
  // The form is back to adding.
  expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument()
})

it('another year moves the pick off a holiday that year already has', () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-04T03:00:00Z'))
  stubFetch(() => jsonResponse(settingsView()))
  const view = settingsView()
  const tet2027 = ['2027-02-05', '2027-02-06', '2027-02-07', '2027-02-08', '2027-02-09']
  const holidays = tet2027.map((date) => ({ date, name: 'Tet' }))
  renderWithQuery(<HolidaysSection settings={{ ...view, config: { ...view.config, holidays } }} />)
  // 2026's Tet is not in the list yet; 2027's is, so the pick moves to the first open one.
  pickHoliday('Lunar New Year')
  fireEvent.click(screen.getByRole('radio', { name: '2027' }))
  expect(screen.getByRole('button', { name: /Holiday to add/ })).toHaveTextContent("New Year's Day")
  expect(screen.getByRole('button', { name: 'Add' })).toBeEnabled()
})

it('lists the yearly holidays apart from the dated ones by year, each with its weekday, the past ones dimmed', () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2027-02-06T03:00:00Z'))
  stubFetch(() => jsonResponse(settingsView()))
  const view = settingsView()
  const holidays = [{ date: '04-30', name: null }, { date: '2026-02-17', name: 'Tet' }, ...TET]
  renderWithQuery(<HolidaysSection settings={{ ...view, config: { ...view.config, holidays } }} />)
  const yearly = screen.getByRole('list', { name: 'Every year' })
  expect(within(yearly).getAllByRole('listitem')).toHaveLength(1)
  const year2027 = screen.getByRole('list', { name: '2027' })
  const tet = within(year2027).getByRole('listitem', { name: /^Tet - 05\/02\/2027/ })
  // Feb 5 2027 is a Friday, Feb 7 a Sunday.
  expect(tet).toHaveTextContent('Fri 05/02 - Sun 07/02')
  expect(tet).toHaveTextContent('3 days')
  expect(tet).not.toHaveAttribute('data-past')
  const past = within(screen.getByRole('list', { name: '2026' })).getByRole('listitem')
  expect(past).toHaveAttribute('data-past', 'true')
})

it('suggests Tet stretched to the weekends around it, and adds it under the Tet name', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2025-12-04T03:00:00Z'))
  const fetchMock = stubFetch(() => jsonResponse(settingsView()))
  const view = settingsView()
  renderWithQuery(
    <HolidaysSection settings={{ ...view, config: { ...view.config, holidays: [] } }} />,
  )
  fireEvent.click(screen.getByRole('radio', { name: '2026' }))
  pickHoliday('Lunar New Year (with weekends)')
  expect(screen.getByText('14/02/2026 to 22/02/2026 (9 days)')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Add' }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalled()
  })
  const sent = sentJson(fetchMock) as { holidays: { date: string; name: string }[] }
  expect(sent.holidays).toHaveLength(9)
  expect(new Set(sent.holidays.map((holiday) => holiday.name))).toEqual(new Set(['Lunar New Year']))
})

it('under Custom, each date shows its lunar day', () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2027-02-05T03:00:00Z'))
  stubFetch(() => jsonResponse(settingsView()))
  renderWithQuery(<HolidaysSection settings={withHolidays()} />)
  pickHoliday('Custom')
  stepDay('To', 1)
  expect(screen.getByText('lunar 29/12')).toBeInTheDocument()
  expect(screen.getByText('lunar 1/1')).toBeInTheDocument()
})

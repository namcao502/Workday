import type { SettingsView } from '@workmate/core'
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

// The add form lives in a dialog opened from the top of the section.
function openAdd(): void {
  fireEvent.click(screen.getByRole('button', { name: 'Add holiday' }))
}

// The list shows one year at a time.
function showYear(year: string): void {
  fireEvent.click(screen.getByRole('radio', { name: year }))
}

// A row's actions sit in its three-dots menu.
function rowAction(label: string | RegExp, action: string): void {
  const name = typeof label === 'string' ? `Actions for ${label}` : label
  fireEvent.click(screen.getByRole('button', { name }))
  fireEvent.click(screen.getByRole('menuitem', { name: action }))
}

// The holiday list to add from: a public holiday of the chosen year, or Custom for typed dates.
function pickHoliday(name: string): void {
  if (screen.queryByRole('dialog') === null) {
    openAdd()
  }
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

  showYear('2027')
  rowAction('Tet - 08/02/2027', 'Remove')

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
  showYear('2027')
  expect(screen.getByRole('listitem', { name: label })).toBeInTheDocument()
  rowAction(label, 'Remove')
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
  openAdd()
  expect(screen.getByRole('dialog', { name: 'Add holiday' })).toBeInTheDocument()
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
  openAdd()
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
  showYear('2027')
  rowAction('Tet - 05/02/2027 to 07/02/2027 (3 days)', 'Edit')
  expect(screen.getByRole('dialog', { name: 'Edit holiday' })).toBeInTheDocument()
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
  // Saving closes the dialog.
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull()
  })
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

it('shows one year at a time, the yearly holidays in it on their dates, each with its weekday, the past ones dimmed', () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2027-02-06T03:00:00Z'))
  stubFetch(() => jsonResponse(settingsView()))
  const view = settingsView()
  const holidays = [{ date: '04-30', name: null }, { date: '2026-02-17', name: 'Tet' }, ...TET]
  renderWithQuery(<HolidaysSection settings={{ ...view, config: { ...view.config, holidays } }} />)
  // This year first.
  const year2027 = screen.getByRole('list', { name: '2027' })
  const rows = within(year2027).getAllByRole('listitem')
  expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual([
    'Tet - 05/02/2027 to 07/02/2027 (3 days)',
    'Reunification Day - 30/04 every year',
  ])
  // Feb 5 2027 is a Friday, Feb 7 a Sunday; Apr 30 2027 a Friday.
  expect(rows[0]).toHaveTextContent('Fri 05/02 - Sun 07/02')
  expect(rows[0]).toHaveTextContent('3 days')
  expect(rows[0]).not.toHaveAttribute('data-past')
  expect(rows[1]).toHaveTextContent('Fri 30/04')
  expect(within(rows[1] as HTMLElement).getByText('Every year')).toBeInTheDocument()
  // Feb 6 and 7 are a weekend: they count as days off, but not as working days missed.
  expect(screen.getByText('4 days off (2 on working days)')).toBeInTheDocument()

  showYear('2026')
  const year2026 = within(screen.getByRole('list', { name: '2026' })).getAllByRole('listitem')
  expect(year2026).toHaveLength(2)
  expect(screen.getByText('2 days off (2 on working days)')).toBeInTheDocument()
  expect(year2026.every((row) => row.getAttribute('data-past') === 'true')).toBe(true)
})

it('suggests Tet stretched to the weekends around it, and adds it under the Tet name', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2025-12-04T03:00:00Z'))
  const fetchMock = stubFetch(() => jsonResponse(settingsView()))
  const view = settingsView()
  renderWithQuery(
    <HolidaysSection settings={{ ...view, config: { ...view.config, holidays: [] } }} />,
  )
  openAdd()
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

it('fills in the holidays through 2030 that the list lacks, with an undo', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-04T03:00:00Z'))
  const fetchMock = stubFetch(() => jsonResponse(settingsView()))
  renderWithQuery(
    <>
      <HolidaysSection settings={withHolidays()} />
      <UndoHost />
    </>,
  )

  fireEvent.click(screen.getByRole('button', { name: 'Fill in holidays through 2030' }))

  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
  const saved = (sentJson(fetchMock) as { holidays: { date: string; tentative?: boolean }[] })
    .holidays
  expect(saved.filter((holiday) => holiday.date === '04-30')).toHaveLength(1)
  expect(saved.some((holiday) => holiday.date.startsWith('2030-'))).toBe(true)
  expect(saved.find((holiday) => holiday.date === '2027-02-08')).toEqual({
    date: '2027-02-08',
    name: 'Tet',
  })
  expect(screen.getByText(/Added \d+ holiday days/)).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
  expect(JSON.parse(fetchMock.mock.calls[1]?.[1]?.body as string)).toEqual({ holidays: LIST })
})

it('a tentative holiday is marked, and confirming it saves its days as certain', async () => {
  const fetchMock = stubFetch(() => jsonResponse(settingsView()))
  const view = settingsView()
  const holidays = [{ date: '2027-09-03', name: 'National Day (second day)', tentative: true }]
  renderWithQuery(<HolidaysSection settings={{ ...view, config: { ...view.config, holidays } }} />)
  showYear('2027')
  const row = screen.getByRole('listitem', { name: /National Day \(second day\)/ })
  expect(within(row).getByText('To confirm')).toBeInTheDocument()

  rowAction(/^Actions for National Day/, 'Confirm')

  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalled()
  })
  expect(sentJson(fetchMock)).toEqual({
    holidays: [{ date: '2027-09-03', name: 'National Day (second day)' }],
  })
  expect(within(row).queryByText('To confirm')).not.toBeInTheDocument()
})

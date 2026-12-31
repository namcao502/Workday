import type { TimesheetConfig } from '@workmate/core'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  jsonResponse,
  renderRemote,
  renderWithQuery,
  stubFetch,
  stubMatchMedia,
} from '../testSupport.js'
import { HeaderSlotContext } from '../ui/HeaderSlot.js'
import { TimesheetPage } from './TimesheetPage.js'
import {
  backend,
  bodyOf,
  callsTo,
  connectedSettings,
  queued,
  timesheetView,
} from './timesheetTestSupport.js'

const MORNING_UTC = '2026-11-12T03:00:00Z' // 10:00 in Ho Chi Minh
const EVENING_UTC = '2026-11-12T11:30:00Z' // 18:30 in Ho Chi Minh

function card(name: RegExp): HTMLElement {
  return screen.getByRole('group', { name })
}

function openAt(isoTime: string): void {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(isoTime))
}

async function typeTickets(text: string): Promise<HTMLElement> {
  const input = await screen.findByRole('textbox', { name: 'Tickets' })
  fireEvent.change(input, { target: { value: text } })
  return input
}

beforeEach(() => {
  stubMatchMedia(false)
  openAt(MORNING_UTC)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('adding typed tickets posts the date, the keys and null minutes for an even split', async () => {
  const fetchMock = backend(timesheetView())
  renderWithQuery(<TimesheetPage />)
  await typeTickets('MDP-1, 2')
  fireEvent.click(screen.getByRole('button', { name: 'Add to queue' }))
  await waitFor(() => {
    expect(bodyOf(fetchMock, '/api/timesheet/queue')).toEqual({
      date: '2026-11-12',
      tickets: ['MDP-1', 'MDP-2'],
      minutes: null,
    })
  })
})

it('the add button is disabled when the typed day goes over 8h', async () => {
  backend(timesheetView())
  renderWithQuery(<TimesheetPage />)
  await typeTickets('MDP-1')
  expect(screen.getByRole('button', { name: 'Add to queue' })).toBeEnabled()
  const hours = screen.getByLabelText('Hours for MDP-1')
  fireEvent.change(hours, { target: { value: '16' } })
  fireEvent.blur(hours)
  expect(screen.getByText('16h - over 8h')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Add to queue' })).toBeDisabled()
})

it('Log now for today before 6 PM is disabled and says after 6 PM', async () => {
  backend(timesheetView({ queue: [queued('2026-11-12')] }))
  renderWithQuery(<TimesheetPage />)
  const today = await screen.findByRole('group', { name: /THU 12/ })
  const button = within(today).getByRole('button', { name: /Log now/ })
  expect(button).toBeDisabled()
  expect(button).toHaveTextContent('after 6 PM')
  expect(within(today).getByText(/Auto-logs at 6:00 PM \(8h left\)/)).toBeInTheDocument()
})

it('a queued day edits its hours in a dialog from the card menu, not inline', async () => {
  const fetchMock = backend(timesheetView({ queue: [queued('2026-11-11', ['MDP-1', 'MDP-2'])] }))
  renderWithQuery(<TimesheetPage />)
  const day = await screen.findByRole('group', { name: /WED 11/ })
  expect(within(day).queryByLabelText('Hours for MDP-1')).toBeNull()
  fireEvent.click(within(day).getByRole('button', { name: 'Day actions' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit hours...' }))
  const dialog = await screen.findByRole('dialog', { name: /Edit hours/ })
  expect(within(dialog).getByText(/nothing already logged in HRM or TSC/)).toBeInTheDocument()
  const hours = within(dialog).getByLabelText('Hours for MDP-1')
  fireEvent.change(hours, { target: { value: '6' } })
  expect(within(dialog).getByText('10h / 8h')).toBeInTheDocument()
  expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled()
  fireEvent.change(hours, { target: { value: '3' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Half an hour more for MDP-2' }))
  expect(within(dialog).getByText('7.5h / 8h')).toBeInTheDocument()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
  await waitFor(() => {
    expect(bodyOf(fetchMock, '/api/timesheet/queue/2026-11-11/minutes')).toEqual({
      tickets: ['MDP-1', 'MDP-2'],
      minutes: [180, 270],
    })
  })
})

it('a queued day past the run reads Retry', async () => {
  backend(timesheetView({ queue: [queued('2026-11-11')] }))
  renderWithQuery(<TimesheetPage />)
  const day = await screen.findByRole('group', { name: /WED 11/ })
  expect(within(day).getByRole('button', { name: 'Retry' })).toBeEnabled()
  expect(within(day).getByText('Past the auto-log time, not logged yet')).toBeInTheDocument()
})

it('the first visit reads this week with allowSniff, the previous week without', async () => {
  const fetchMock = backend(timesheetView())
  renderWithQuery(<TimesheetPage />)
  await screen.findByRole('group', { name: /MON 9/ })
  await waitFor(() => {
    expect(callsTo(fetchMock, '/api/timesheet/week')).toBe(1)
  })
  expect(bodyOf(fetchMock, '/api/timesheet/week')).toEqual({
    monday: '2026-11-09',
    allowSniff: true,
  })
  fireEvent.click(screen.getByRole('button', { name: 'Previous week' }))
  await waitFor(() => {
    expect(callsTo(fetchMock, '/api/timesheet/week')).toBe(2)
  })
  expect(bodyOf(fetchMock, '/api/timesheet/week', 1)).toEqual({
    monday: '2026-11-02',
    allowSniff: false,
  })
})

it('a day card shows leave, the logged hours, or Nothing logged by its state', async () => {
  backend(timesheetView())
  renderWithQuery(<TimesheetPage />)
  const off = await screen.findByRole('group', { name: /TUE 10/ })
  expect(within(off).getByText('Leave')).toBeInTheDocument()
  expect(within(off).getByText('Approved in HRM')).toBeInTheDocument()
  const monday = card(/MON 9/)
  expect(within(monday).getByText(/8h/)).toBeInTheDocument()
  expect(within(monday).getByText(/MDP-1, MDP-2/)).toBeInTheDocument()
  expect(within(card(/WED 11/)).getByText(/Nothing logged/)).toBeInTheDocument()
  expect(within(card(/FRI 13/)).getByText('not yet')).toBeInTheDocument()
})

it('a leave day not approved yet says Day of leave, not approved', async () => {
  const base = timesheetView()
  const week = base.week
  const coverage = (week?.coverage ?? []).map((day) =>
    day.date === '2026-11-10' ? { ...day, leaveApproved: false } : day,
  )
  backend({ ...base, week: week === null ? null : { ...week, coverage } })
  renderWithQuery(<TimesheetPage />)
  const off = await screen.findByRole('group', { name: /TUE 10/ })
  expect(within(off).getByText('Day of leave')).toBeInTheDocument()
  expect(within(off).queryByText('Approved in HRM')).toBeNull()
})

it('a day with afternoon leave says so on its card', async () => {
  const base = timesheetView()
  const week = base.week
  const coverage = (week?.coverage ?? []).map((day) =>
    day.date === '2026-11-11' ? { ...day, halfLeave: 'afternoon' as const } : day,
  )
  backend({ ...base, week: week === null ? null : { ...week, coverage } })
  renderWithQuery(<TimesheetPage />)
  const wednesday = await screen.findByRole('group', { name: /WED 11/ })
  expect(within(wednesday).getByText('Afternoon leave')).toBeInTheDocument()
})

it('a holiday card says Public holiday and the holiday name', async () => {
  const base = timesheetView()
  const week = base.week
  const coverage = (week?.coverage ?? []).map((day) =>
    day.date === '2026-11-10' ? { ...day, holiday: { date: '11-10', name: 'Company day' } } : day,
  )
  backend({ ...base, week: week === null ? null : { ...week, coverage } })
  renderWithQuery(<TimesheetPage />)
  const off = await screen.findByRole('group', { name: /TUE 10/ })
  expect(within(off).getByText('Public holiday')).toBeInTheDocument()
  expect(within(off).getByText('Company day')).toBeInTheDocument()
})

it('an empty past day says Reading while the week read runs, not Nothing logged', async () => {
  const base = timesheetView()
  backend({ ...base, week: base.week === null ? null : { ...base.week, reading: true } })
  renderWithQuery(<TimesheetPage />)
  const wednesday = await screen.findByRole('group', { name: /WED 11/ })
  expect(within(wednesday).getByText('Reading...')).toBeInTheDocument()
  expect(within(wednesday).queryByText(/Nothing logged/)).toBeNull()
})

it('the week block lists each ticket with its summary and hours, no bar to squeeze the summary', async () => {
  const base = timesheetView()
  const task = {
    date: '2026-11-09',
    ticketKey: 'MDP-1',
    summary: 'Partner Substitution SKUs',
    workingSeconds: 4 * 3600,
  }
  backend({
    ...base,
    week: base.week === null ? null : { ...base.week, hrmTasks: [task] },
  })
  renderWithQuery(<TimesheetPage />)
  const block = await screen.findByRole('region', { name: 'This week by ticket' })
  const row = within(block).getByText('Partner Substitution SKUs')
  // The summary's column takes the room the others leave.
  expect(row.closest('[data-ticket]')?.parentElement).toHaveClass(
    'grid-cols-[auto_minmax(0,1fr)_auto_auto]',
  )
  expect(within(block).getByText('4h')).toBeInTheDocument()
  expect(block.querySelector('.h-2')).toBeNull()
})

it('day cards show only the key, the week block the summary, and pointing at one lights up the other', async () => {
  const base = timesheetView({ queue: [queued('2026-11-11')] })
  const task = {
    date: '2026-11-09',
    ticketKey: 'MDP-9',
    summary: 'Sticker WIP filters',
    workingSeconds: 4 * 3600,
  }
  const check = {
    key: 'MDP-1',
    status: 'valid',
    summary: 'Queued one',
    isMine: true,
    suggestedKey: null,
  }
  backend({ ...base, week: base.week === null ? null : { ...base.week, hrmTasks: [task] } }, [
    check,
  ])
  renderWithQuery(<TimesheetPage />)
  await screen.findByRole('group', { name: /MON 9/ })
  // A day's column is too narrow to read a summary: the card keeps the key and the hours.
  expect(within(card(/MON 9/)).queryByText('Sticker WIP filters')).toBeNull()
  const block = screen.getByRole('region', { name: 'This week by ticket' })
  expect(within(block).getByText('Sticker WIP filters')).toBeInTheDocument()
  expect(await within(block).findByText('Queued one', {}, { timeout: 3000 })).toBeInTheDocument()
  expect(within(card(/WED 11/)).queryByText('Queued one')).toBeNull()

  // Pointing at a ticket in a day lights up its row in the week block, where the summary reads, and back.
  const row = (root: HTMLElement): HTMLElement =>
    within(root).getByRole('button', { name: 'MDP-9' }).closest('[data-ticket]') as HTMLElement
  fireEvent.mouseEnter(row(card(/MON 9/)))
  expect(row(block)).toHaveAttribute('data-highlighted', 'true')
  fireEvent.mouseLeave(row(card(/MON 9/)))
  expect(row(block)).toHaveAttribute('data-highlighted', 'false')
  fireEvent.mouseEnter(row(block))
  expect(row(card(/MON 9/))).toHaveAttribute('data-highlighted', 'true')
})

it('marks today with a Today chip, and only today', async () => {
  backend(timesheetView())
  renderWithQuery(<TimesheetPage />)
  await screen.findByRole('group', { name: /THU 12/ })
  expect(within(card(/THU 12/)).getByText('Today')).toBeInTheDocument()
  expect(within(card(/WED 11/)).queryByText('Today')).toBeNull()
})

it('pressing anywhere on a day card picks that day', async () => {
  backend(timesheetView({ queue: [queued('2026-11-11')] }))
  renderWithQuery(<TimesheetPage />)
  await screen.findByRole('group', { name: /MON 9/ })
  // The entry sits in the picked day's card, and moves with the pick.
  const entryIn = (day: HTMLElement): HTMLElement | null =>
    within(day).queryByRole('textbox', { name: 'Tickets' })
  expect(entryIn(card(/THU 12/))).not.toBeNull()
  const monday = await screen.findByRole('group', { name: /MON 9/ })
  fireEvent.click(within(monday).getByText(/MDP-1, MDP-2/))
  expect(entryIn(monday)).not.toBeNull()
  expect(entryIn(card(/THU 12/))).toBeNull()
  const wednesday = card(/WED 11/)
  fireEvent.click(within(wednesday).getByText(/Past the auto-log time/))
  expect(entryIn(wednesday)).not.toBeNull()
})

it('a ticket that is not mine shows Use KEY and the button swaps the key in the box', async () => {
  const check = {
    key: 'MDP-6798',
    status: 'valid',
    summary: 'Fix it',
    isMine: false,
    suggestedKey: 'MDP-6789',
  }
  backend(timesheetView(), [check])
  renderWithQuery(<TimesheetPage />)
  const input = await typeTickets('MDP-6798')
  expect(await screen.findByText('Not your ticket', {}, { timeout: 3000 })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Use MDP-6789' }))
  expect(input).toHaveValue('MDP-6789')
})

it('Log OFF asks before calling the server', async () => {
  const fetchMock = backend(timesheetView())
  renderWithQuery(<TimesheetPage />)
  await screen.findByRole('textbox', { name: 'Tickets' })
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Log OFF...' }))
  const dialog = screen.getByRole('dialog')
  expect(dialog).toHaveTextContent(
    "Mark Thu, Nov 12 as OFF in TSC? This overwrites the day's cell.",
  )
  expect(callsTo(fetchMock, '/api/timesheet/off')).toBe(0)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Log OFF' }))
  await waitFor(() => {
    expect(bodyOf(fetchMock, '/api/timesheet/off')).toEqual({ date: '2026-11-12' })
  })
})

it('Log OFF through a later day logs each working day in turn, skipping the weekend', async () => {
  const fetchMock = backend(timesheetView())
  renderWithQuery(<TimesheetPage />)
  await screen.findByRole('textbox', { name: 'Tickets' })
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Log OFF...' }))
  const dialog = screen.getByRole('dialog')
  // Thu Nov 12 through Tue Nov 17: five presses on the day segment.
  const day = within(dialog).getByRole('spinbutton', { name: /day/i })
  for (let press = 0; press < 5; press += 1) {
    fireEvent.keyDown(day, { key: 'ArrowUp' })
  }
  expect(dialog).toHaveTextContent(
    'Mark 4 working days, Thu, Nov 12 to Tue, Nov 17, as OFF in TSC?',
  )
  fireEvent.click(within(dialog).getByRole('button', { name: 'Log OFF' }))
  await waitFor(() => {
    expect(callsTo(fetchMock, '/api/timesheet/off')).toBe(4)
  })
  const dates = [0, 1, 2, 3].map((index) => bodyOf(fetchMock, '/api/timesheet/off', index))
  expect(dates).toEqual(
    ['2026-11-12', '2026-11-13', '2026-11-16', '2026-11-17'].map((date) => ({ date })),
  )
  expect(await screen.findByText('Logged OFF for 4 days')).toBeInTheDocument()
})

it('the reminder banner shows after the 6 PM reminder until today is queued', async () => {
  openAt(EVENING_UTC)
  const lastRun = { kind: 'reminder', at: EVENING_UTC, trigger: 'schedule' } as const
  backend(timesheetView({ lastRun }))
  renderWithQuery(<TimesheetPage />)
  const banner = 'Nothing is queued for today - log your work before you leave.'
  expect(await screen.findByText(banner)).toBeInTheDocument()
  cleanup()
  backend(timesheetView({ lastRun, queue: [queued('2026-11-12')] }))
  renderWithQuery(<TimesheetPage />)
  await screen.findByRole('group', { name: /THU 12/ })
  expect(screen.queryByText(banner)).not.toBeInTheDocument()
})

it('a timesheet act device keeps the input and Retry', async () => {
  backend(timesheetView({ queue: [queued('2026-11-11')] }))
  renderRemote(<TimesheetPage />)
  const day = await screen.findByRole('group', { name: /WED 11/ })
  expect(within(day).getByRole('button', { name: 'Retry' })).toBeEnabled()
  expect(screen.getByRole('textbox', { name: 'Tickets' })).toBeInTheDocument()
})

it('says which parts of the week read are running, done or failed', async () => {
  const base = timesheetView()
  backend({
    ...base,
    week: {
      ...(base.week ?? {
        monday: '2026-11-09',
        reading: true,
        coverage: null,
        review: null,
        hrmTasks: null,
        readAt: null,
        steps: [],
      }),
      reading: true,
      steps: [
        { id: 'tsc', state: 'done' },
        { id: 'hrmHours', state: 'running' },
        { id: 'hrmTasks', state: 'pending' },
        { id: 'jira', state: 'failed' },
      ],
    },
  })
  renderWithQuery(<TimesheetPage />)
  expect(await screen.findByText(/Reading the week's logs:/)).toBeInTheDocument()
  const states = [...document.querySelectorAll('[data-state]')].map((node) => [
    node.textContent,
    node.getAttribute('data-state'),
  ])
  expect(states).toEqual([
    ['✓TSC sheet', 'done'],
    ['HRM hours', 'running'],
    ['-HRM tasks', 'pending'],
    ['!Jira tickets', 'failed'],
  ])
})

it('a worked-on ticket queues for the selected day with one press', async () => {
  const fetchMock = backend(
    timesheetView(),
    [],
    [{ ticketKey: 'MDP-7', summary: 'Seven', commits: 2, claude: true, shareMinutes: 480 }],
  )
  renderWithQuery(<TimesheetPage />)
  fireEvent.click(
    await screen.findByRole('button', { name: /MDP-7 2 commits - Claude - suggests 8h/ }),
  )
  await waitFor(() => {
    expect(bodyOf(fetchMock, '/api/timesheet/queue')).toEqual({
      date: '2026-11-12',
      tickets: ['MDP-7'],
      minutes: null,
    })
  })
})
it('the worked-on suggestions sit inside the picked day card', async () => {
  backend(
    timesheetView(),
    [],
    [{ ticketKey: 'MDP-7', summary: 'Seven', commits: 2, claude: true, shareMinutes: 480 }],
  )
  renderWithQuery(<TimesheetPage />)
  await screen.findByRole('group', { name: /THU 12/ })
  expect(
    await within(card(/THU 12/)).findByRole('button', { name: /MDP-7 2 commits/ }),
  ).toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: /MDP-7 2 commits/ })).toHaveLength(1)
})

it('a server that has no week yet is asked to read it, even when the page was visited before', async () => {
  const fetchMock = backend(timesheetView({ week: null }))
  renderWithQuery(<TimesheetPage />)
  await waitFor(() => {
    expect(callsTo(fetchMock, '/api/timesheet/week')).toBe(1)
  })
})
it('Read again reads with the background browser, and a day with no token says how to read it', async () => {
  const base = timesheetView()
  const week = base.week
  if (week === null || week.coverage === null) {
    throw new Error('fixture has no week')
  }
  const noToken = timesheetView({
    week: {
      ...week,
      coverage: week.coverage.map((day) =>
        day.tscState === 'notDue' ? day : { ...day, tscState: 'noToken' as const },
      ),
    },
  })
  const fetchMock = backend(noToken)
  renderWithQuery(<TimesheetPage />)
  expect(await screen.findByText(/TSC not read yet: Read again reads it/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Read again' }))
  await waitFor(() => {
    expect(bodyOf(fetchMock, '/api/timesheet/week', 1)).toEqual({
      monday: '2026-11-09',
      allowSniff: true,
    })
  })
})

it('the week reads as one column per day in week order, each with its HRM, the totals beside', async () => {
  backend(timesheetView())
  renderWithQuery(<TimesheetPage />)
  await screen.findByRole('group', { name: /MON 9/ })
  const names = screen
    .getAllByRole('group')
    .map((group) => group.getAttribute('aria-label'))
    .filter((name) => name !== null && /^(MON|TUE|WED|THU|FRI) /.test(name))
  expect(names).toEqual(['MON 9', 'TUE 10', 'WED 11', 'THU 12', 'FRI 13'])
  expect(within(card(/MON 9/)).getByText('HRM')).toBeInTheDocument()
  expect(within(card(/WED 11/)).getByText('0h / 8h')).toBeInTheDocument()
  const totals = screen.getByRole('region', { name: 'HRM and TSC this week' })
  expect(totals).toHaveTextContent('8h / 32h')
  expect(totals).toHaveTextContent('1 / 3')
  expect(screen.getByText('Still missing: WED 11 (HRM, TSC)')).toBeInTheDocument()
  expect(
    screen.getByText(
      'Today still needs HRM 8h, TSC - add tickets to its card, they log at 6:00 PM',
    ),
  ).toBeInTheDocument()
})

it('the menu says when the week was read, and offers another day to log', async () => {
  const base = timesheetView()
  const week = base.week === null ? null : { ...base.week, readAt: '2026-11-12T02:31:00Z' }
  backend({ ...base, week })
  renderWithQuery(<TimesheetPage />)
  await screen.findByRole('group', { name: /THU 12/ })
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
  expect(await screen.findByRole('menuitem', { name: /Read again \(9:31\sAM\)/ })).toBeVisible()
  expect(document.querySelector('input[name="log-date"]')).toBeNull()
  fireEvent.click(screen.getByRole('menuitem', { name: 'Another day...' }))
  expect(document.querySelector('input[name="log-date"]')).toHaveValue('2026-11-12')
})

it('another week moves the entry to its Monday', async () => {
  backend(timesheetView())
  renderWithQuery(<TimesheetPage />)
  await screen.findByRole('group', { name: /THU 12/ })
  fireEvent.click(screen.getByRole('button', { name: 'Next week' }))
  expect(
    within(await screen.findByRole('group', { name: /MON 16/ })).getByRole('textbox'),
  ).toBeInTheDocument()
})

it('the top bar holds the view switch and the week; the typed tickets show on the page', async () => {
  backend(timesheetView())
  const slot = document.createElement('div')
  document.body.appendChild(slot)
  renderWithQuery(
    <HeaderSlotContext.Provider value={slot}>
      <TimesheetPage />
    </HeaderSlotContext.Provider>,
  )
  const input = await typeTickets('MDP-1')
  expect(slot).not.toContainElement(input)
  expect(slot).toContainElement(screen.getByTestId('week-nav'))
  expect(slot).toContainElement(screen.getByRole('radio', { name: 'Report' }))
  expect(await screen.findByText('not added yet')).toBeInTheDocument()
  slot.remove()
})

it('Open Settings on a not-connected banner goes to the timesheet settings', async () => {
  backend(timesheetView({ tscConnected: false }))
  renderWithQuery(<TimesheetPage />)
  fireEvent.click(await screen.findByRole('button', { name: 'Open Settings' }))
  expect(window.location.hash).toBe('#/settings/timesheet')
})

it('a failed timesheet read shows the error instead of the skeleton', async () => {
  stubFetch(() => new Response('boom', { status: 500 }))
  renderWithQuery(<TimesheetPage />)
  expect(
    await screen.findByText(
      /^Could not load this page: The Workmate server hit an error \(500\)\..*server\.log/,
    ),
  ).toBeInTheDocument()
})

it('a failed add says why, not just that the request failed', async () => {
  const inner = backend(timesheetView())
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
    url === '/api/timesheet/queue'
      ? Promise.resolve(new Response('boom', { status: 500 }))
      : inner(url, init),
  )
  renderWithQuery(<TimesheetPage />)
  await typeTickets('MDP-1')
  fireEvent.click(screen.getByRole('button', { name: 'Add to queue' }))
  expect(
    await screen.findByText(/^The Workmate server hit an error \(500\)\..*server\.log/),
  ).toBeInTheDocument()
})

it('the week table and its missing-hours warnings wait until TSC and HRM are connected', async () => {
  backend(timesheetView({ hrmConnected: false }))
  renderWithQuery(<TimesheetPage />)
  await screen.findByRole('textbox', { name: 'Tickets' })
  expect(screen.queryByRole('region', { name: 'HRM and TSC this week' })).toBeNull()
  expect(within(card(/WED 11/)).queryByText('HRM')).toBeNull()
})

it('at midnight into a new week the page follows: it reads the new week and logs to the new day', async () => {
  // Sunday 23:58 in Ho Chi Minh; the page shows the week of Mon 9.
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
  vi.setSystemTime(new Date('2026-11-15T16:58:00Z'))
  const fetchMock = backend(timesheetView({ today: '2026-11-15' }))
  renderWithQuery(<TimesheetPage />)
  await screen.findByRole('group', { name: /MON 9/ })
  const readsBefore = callsTo(fetchMock, '/api/timesheet/week')

  await act(async () => {
    vi.advanceTimersByTime(3 * 60_000)
    await Promise.resolve()
  })

  await waitFor(() => {
    expect(callsTo(fetchMock, '/api/timesheet/week')).toBe(readsBefore + 1)
  })
  expect(bodyOf(fetchMock, '/api/timesheet/week', readsBefore)).toEqual({
    monday: '2026-11-16',
    allowSniff: false,
  })
  await typeTickets('MDP-1')
  fireEvent.click(screen.getByRole('button', { name: 'Add to queue' }))
  await waitFor(() => {
    expect(bodyOf(fetchMock, '/api/timesheet/queue')).toMatchObject({ date: '2026-11-16' })
  })
})

it('TSC and HRM both missing make one banner, not two, on a PC as on a phone', async () => {
  backend(timesheetView({ tscConnected: false, hrmConnected: false }))
  renderWithQuery(<TimesheetPage />)
  expect(
    await screen.findByText('TSC and HRM are not connected - open Settings'),
  ).toBeInTheDocument()
  expect(screen.queryByText('TSC is not connected - open Settings')).not.toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: 'Open Settings' })).toHaveLength(1)
})

it('a phone shows an empty day as one line, and the entry in the card of today', async () => {
  stubMatchMedia(true)
  backend(timesheetView())
  renderWithQuery(<TimesheetPage />)
  const wednesday = await screen.findByRole('group', { name: /WED 11/ })
  expect(within(wednesday).getByText('Nothing logged')).toBeInTheDocument()
  expect(within(card(/THU 12/)).getByRole('textbox', { name: 'Tickets' })).toBeInTheDocument()
})

it('a phone lists today first, and a day already done as one line until it is picked', async () => {
  stubMatchMedia(true)
  backend(timesheetView())
  renderWithQuery(<TimesheetPage />)
  const monday = await screen.findByRole('group', { name: /MON 9/ })
  const days = screen.getAllByRole('group', { name: /^(MON|TUE|WED|THU|FRI) / })
  expect(days[0]).toHaveAccessibleName(/THU 12/)
  expect(monday).not.toHaveTextContent('TSC')
  expect(monday).toHaveTextContent('8h')
  fireEvent.click(monday)
  expect(monday).toHaveTextContent('MDP-1, MDP-2')
})

function dragData(): DataTransfer {
  const data = new Map<string, string>()
  return {
    effectAllowed: 'none',
    dropEffect: 'none',
    get types() {
      return [...data.keys()]
    },
    setData: (type: string, value: string) => data.set(type, value),
    getData: (type: string) => data.get(type) ?? '',
  } as unknown as DataTransfer
}

async function weekRow(key: string): Promise<HTMLElement> {
  const block = await screen.findByRole('region', { name: 'This week by ticket' })
  return block.querySelector(`[data-ticket="${key}"]`) as HTMLElement
}

it('a ticket dragged from the week block onto a day queues there, as a typed one does', async () => {
  const fetchMock = backend(timesheetView({ queue: [queued('2026-11-12', ['MDP-9'])] }))
  renderWithQuery(<TimesheetPage />)
  const dataTransfer = dragData()
  const row = await weekRow('MDP-9')
  expect(row).toHaveAttribute('draggable', 'true')
  fireEvent.dragStart(row, { dataTransfer })
  const day = card(/WED 11/)
  fireEvent.dragOver(day, { dataTransfer })
  expect(day).toHaveAttribute('data-drop', 'true')
  fireEvent.drop(day, { dataTransfer })
  expect(day).toHaveAttribute('data-drop', 'false')
  await waitFor(() => {
    expect(bodyOf(fetchMock, '/api/timesheet/queue')).toEqual({
      date: '2026-11-11',
      tickets: ['MDP-9'],
      minutes: null,
    })
  })
})

it('a day card ignores a drag that is not a ticket', async () => {
  const fetchMock = backend(timesheetView({ queue: [queued('2026-11-12', ['MDP-9'])] }))
  renderWithQuery(<TimesheetPage />)
  await weekRow('MDP-9')
  const dataTransfer = dragData()
  dataTransfer.setData('text/plain', 'some text')
  const day = card(/WED 11/)
  fireEvent.dragOver(day, { dataTransfer })
  expect(day).toHaveAttribute('data-drop', 'false')
  fireEvent.drop(day, { dataTransfer })
  expect(callsTo(fetchMock, '/api/timesheet/queue')).toBe(0)
})

it('the week block adds a ticket to the picked day with a press, for a phone or a keyboard', async () => {
  const fetchMock = backend(timesheetView({ queue: [queued('2026-11-12', ['MDP-9'])] }))
  renderWithQuery(<TimesheetPage />)
  await weekRow('MDP-9')
  // The picked day (today) already holds it: there is nothing to add.
  expect(screen.queryByRole('button', { name: /^Add MDP-9 to/ })).toBeNull()
  fireEvent.click(card(/WED 11/))
  fireEvent.click(screen.getByRole('button', { name: 'Add MDP-9 to Wed, Nov 11' }))
  await waitFor(() => {
    expect(bodyOf(fetchMock, '/api/timesheet/queue')).toEqual({
      date: '2026-11-11',
      tickets: ['MDP-9'],
      minutes: null,
    })
  })
})

it('a day with no work found says so instead of hiding the suggestions', async () => {
  backend(timesheetView())
  renderWithQuery(<TimesheetPage />)
  await screen.findByRole('group', { name: /THU 12/ })
  const note = 'No other started ticket has commits or Claude work on this day.'
  expect(await within(card(/THU 12/)).findByText(note)).toBeInTheDocument()
  // A logged day and a day still to come have nothing to suggest.
  fireEvent.click(card(/MON 9/))
  await waitFor(() => {
    expect(screen.queryByText(note)).toBeNull()
  })
  fireEvent.click(card(/FRI 13/))
  expect(screen.queryByText(note)).toBeNull()
})

it('a day that already holds the ticket does not take it again', async () => {
  backend(timesheetView({ queue: [queued('2026-11-12', ['MDP-9'])] }))
  renderWithQuery(<TimesheetPage />)
  const dataTransfer = dragData()
  fireEvent.dragStart(await weekRow('MDP-9'), { dataTransfer })
  fireEvent.dragOver(card(/THU 12/), { dataTransfer })
  expect(card(/THU 12/)).toHaveAttribute('data-drop', 'false')
})

it('the menu opens the TSC sheet and the HRM site once their addresses are set', async () => {
  const base = connectedSettings()
  const timesheet: TimesheetConfig = {
    logTime: '18:00',
    hrm: {
      mcpUrl: 'https://api.example.com/mcp',
      projectId: 'P-1',
      webUrl: 'https://hrm.example.com',
    },
    tsc: {
      shareUrl: 'https://share.example.com/x',
      worksheetPattern: 'Daily Reports - {year}',
      columns: ['M'],
      headerRows: 2,
      offMarker: 'OFF',
      offFillColor: '#FFFF00',
      tokenPages: ['https://a.example.com'],
      driveId: null,
      itemId: null,
    },
  }
  stubFetch((url) =>
    url === '/api/settings'
      ? jsonResponse({ ...base, config: { ...base.config, timesheet } })
      : jsonResponse(url === '/api/timesheet' ? timesheetView() : []),
  )
  renderWithQuery(<TimesheetPage />)
  const open = vi.fn()
  vi.stubGlobal('open', open)
  await screen.findByRole('group', { name: /THU 12/ })
  for (const [name, url] of [
    ['TSC', 'https://share.example.com/x'],
    ['HRM', 'https://hrm.example.com'],
  ] as const) {
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: `Open ${name} in the browser` }))
    expect(open).toHaveBeenLastCalledWith(url, '_blank', 'noopener,noreferrer')
  }
})

it('the menu has no links while the addresses are not set', async () => {
  backend(timesheetView())
  renderWithQuery(<TimesheetPage />)
  await screen.findByRole('group', { name: /THU 12/ })
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
  await screen.findByRole('menuitem', { name: 'Read again' })
  expect(screen.queryByRole('menuitem', { name: /in the browser/ })).toBeNull()
})

it('a day on leave does not take a dragged ticket', async () => {
  backend(timesheetView({ queue: [queued('2026-11-12', ['MDP-9'])] }))
  renderWithQuery(<TimesheetPage />)
  const dataTransfer = dragData()
  fireEvent.dragStart(await weekRow('MDP-9'), { dataTransfer })
  fireEvent.dragOver(card(/TUE 10/), { dataTransfer })
  expect(card(/TUE 10/)).toHaveAttribute('data-drop', 'false')
  fireEvent.dragOver(card(/WED 11/), { dataTransfer })
  expect(card(/WED 11/)).toHaveAttribute('data-drop', 'true')
})

import { fireEvent, screen, waitFor } from '@testing-library/react'
import type { JiraConfig, WorkView } from '@workmate/core'
import { afterEach, expect, it, vi } from 'vitest'
import { jsonResponse, renderWithQuery, settingsView, stubFetch } from '../testSupport.js'
import { SuggestionsCard, suggestionDueUrgency } from './SuggestionsCard.js'
import { suggestion } from './workTestSupport.js'

afterEach(() => {
  vi.unstubAllGlobals()
})

type Suggestions = NonNullable<WorkView['suggestions']>

function suggestions(count: number): Suggestions {
  const items = Array.from({ length: count }, (_, index) => suggestion(`MDP-${String(index + 1)}`))
  return { epicKey: 'MDP-100', items }
}

it('suggestions card shows ten and Show more adds ten', () => {
  stubFetch(() => jsonResponse({}, 500))
  renderWithQuery(
    <SuggestionsCard
      suggestions={suggestions(25)}
      today="2026-11-12"
      language="en"
      narrow={false}
    />,
  )
  expect(screen.getAllByText(/^Summary of/)).toHaveLength(10)
  fireEvent.click(screen.getByRole('button', { name: 'Show 10 more (15 left)' }))
  expect(screen.getAllByText(/^Summary of/)).toHaveLength(20)
})

it('take shows the holder when someone else has the ticket', async () => {
  const fetchMock = stubFetch((url) =>
    url.endsWith('/take')
      ? jsonResponse({ ok: false, holder: 'Linh' })
      : jsonResponse({ ok: true }),
  )
  renderWithQuery(
    <SuggestionsCard
      suggestions={suggestions(1)}
      today="2026-11-12"
      language="en"
      narrow={false}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Take' }))
  fireEvent.click(screen.getAllByRole('button', { name: 'Take' })[0] as HTMLElement)
  expect(await screen.findByText('Linh already took MDP-1')).toBeInTheDocument()
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/work/suggestions/MDP-1/take',
    expect.objectContaining({ method: 'POST' }),
  )
  await waitFor(() => {
    expect(screen.queryByText('Take MDP-1?')).not.toBeInTheDocument()
  })
})

it('the ticket key and the epic are pills that open Jira', async () => {
  const base = settingsView()
  const jira = { baseUrl: 'https://jira.example.com' } as JiraConfig
  stubFetch(() => jsonResponse({ ...base, config: { ...base.config, jira } }))
  const open = vi.fn()
  vi.stubGlobal('open', open)
  renderWithQuery(
    <SuggestionsCard
      suggestions={suggestions(1)}
      today="2026-11-12"
      language="en"
      narrow={false}
    />,
  )

  fireEvent.click(await screen.findByRole('button', { name: 'MDP-100' }))
  fireEvent.click(screen.getByRole('button', { name: 'MDP-1' }))

  expect(open.mock.calls).toEqual([
    ['https://jira.example.com/browse/MDP-100', '_blank', 'noopener'],
    ['https://jira.example.com/browse/MDP-1', '_blank', 'noopener'],
  ])
})

it('on a phone each suggestion is a card with its facts and the Take and Hide buttons', async () => {
  stubFetch(() => jsonResponse({}, 500))
  const items = [
    {
      ...suggestion('MDP-7', { dueDate: '2026-11-10', devPriority: 1 }),
      similarKey: 'MDP-3',
    },
  ]
  renderWithQuery(
    <SuggestionsCard
      suggestions={{ epicKey: null, items }}
      today="2026-11-12"
      language="en"
      narrow
    />,
  )
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  const card = screen.getByRole('listitem')
  expect(card).toHaveTextContent('Summary of MDP-7 (like MDP-3)')
  expect(card).toHaveTextContent('Task')
  expect(card).toHaveTextContent('To Do')
  expect(card).toHaveTextContent('P1')
  expect(card.querySelector('[data-overdue="true"]')).not.toBeNull()
  expect(screen.getByRole('button', { name: 'Take' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Actions for MDP-7' }))
  expect(await screen.findByRole('menuitem', { name: 'Hide' })).toBeInTheDocument()
})

it('on a wide screen the suggestions are a table like the other views', () => {
  stubFetch(() => jsonResponse({}, 500))
  renderWithQuery(
    <SuggestionsCard
      suggestions={suggestions(2)}
      today="2026-11-12"
      language="en"
      narrow={false}
    />,
  )
  const headers = screen.getAllByRole('columnheader').map((header) => header.textContent)
  expect(headers).toEqual(['Key', 'Summary', 'Type', 'Status', 'Due', 'Actions'])
  expect(screen.getAllByRole('row')).toHaveLength(3)
})

it('a suggestion due date is overdue once passed and due soon within two days', () => {
  expect(suggestionDueUrgency('2026-11-11', '2026-11-12')).toBe('overdue')
  expect(suggestionDueUrgency('2026-11-14', '2026-11-12')).toBe('dueSoon')
  expect(suggestionDueUrgency('2026-11-15', '2026-11-12')).toBe('none')
})

import type { BoardRow } from '@workmate/core'
import { createEvent, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { renderWithQuery } from '../testSupport.js'
import { BoardTable, type RowWork } from './BoardTable.js'
import { boardRow, ticketPr } from './workTestSupport.js'

function work(prs: RowWork['prs']): RowWork {
  return { prs, repoLabels: {}, readyToTest: {}, stages: {}, onReadyToTest: vi.fn() }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

function withPriority(row: BoardRow): BoardRow {
  return { ...row, ticket: { ...row.ticket, devPriority: 2 } }
}

function screenMatches(matches: (query: string) => boolean): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: matches(query),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }))
}

it('PRs sit in a column of their own, not after the summary', () => {
  const rows = [boardRow('MDP-1', 'A long summary'), boardRow('MDP-2', 'No PR yet')]
  renderWithQuery(
    <BoardTable
      rows={rows}
      view="working"
      language="en"
      onAction={vi.fn()}
      work={work({ 'MDP-1': [ticketPr('dev')] })}
    />,
  )
  const headers = screen.getAllByRole('columnheader').map((header) => header.textContent)
  expect(headers.slice(0, 4)).toEqual(['Key', 'Summary', 'PR', 'Status'])
  const [, first, second] = screen.getAllByRole('row')
  if (first === undefined || second === undefined) {
    throw new Error('expected two rows')
  }
  const cells = within(first).getAllByRole('cell')
  expect(within(cells[1] ?? first).queryByRole('button', { name: /PR 1/ })).toBeNull()
  expect(within(cells[2] ?? first).getByRole('button', { name: /PR 1/ })).toBeInTheDocument()
  expect(within(second).queryByRole('button', { name: /PR/ })).toBeNull()
})

it('a table with no PR at all leaves the PR column out', () => {
  renderWithQuery(
    <BoardTable
      rows={[boardRow('MDP-1', 'A summary')]}
      view="working"
      language="en"
      onAction={vi.fn()}
      work={work({})}
    />,
  )
  const headers = screen.getAllByRole('columnheader').map((header) => header.textContent)
  expect(headers).not.toContain('PR')
})

it('label columns are centered while the summary stays left', () => {
  screenMatches(() => false)
  renderWithQuery(
    <BoardTable
      rows={[withPriority(boardRow('MDP-1', 'A summary'))]}
      view="working"
      language="en"
      onAction={vi.fn()}
    />,
  )
  const headers = screen.getAllByRole('columnheader')
  const cells = within(screen.getAllByRole('row')[1] as HTMLElement).getAllByRole('cell')
  for (const index of [0, 2, 3]) {
    expect(headers[index]).toHaveClass('text-center')
    // A short label ("Status", "Trạng thái") stays on one line instead of breaking in two.
    expect(headers[index]).toHaveClass('whitespace-nowrap')
    expect(cells[index]).toHaveClass('text-center')
  }
  expect(headers[1]).not.toHaveClass('text-center')
  expect(cells[1]).not.toHaveClass('text-center')
  // The priority leads the summary; few tickets have one, so it takes no column.
  expect(cells[1]).toHaveTextContent('P2A summary')
})

it('a right click on a row opens its action menu, not the page menu', async () => {
  renderWithQuery(
    <BoardTable
      rows={[boardRow('MDP-1', 'A summary')]}
      view="working"
      language="en"
      onAction={vi.fn()}
    />,
  )
  const summary = screen.getByText('A summary')
  const event = createEvent.contextMenu(summary)
  fireEvent(summary, event)
  expect(event.defaultPrevented).toBe(true)
  expect(await screen.findByRole('menuitem', { name: 'Done' })).toBeInTheDocument()
})

it('one date per ticket: the due date, else the ETA by name', () => {
  const both = boardRow('MDP-1', 'Has both')
  const eta = boardRow('MDP-2', 'Has an ETA')
  renderWithQuery(
    <BoardTable
      rows={[
        { ...both, ticket: { ...both.ticket, dueDate: '2026-11-10', eta: '2026-11-08' } },
        { ...eta, ticket: { ...eta.ticket, dueDate: null, eta: '2026-11-09' } },
      ]}
      view="working"
      language="en"
      onAction={vi.fn()}
    />,
  )
  const headers = screen.getAllByRole('columnheader').map((header) => header.textContent)
  expect(headers).toEqual(['Key', 'Summary', 'Status', 'Due', 'Actions'])
  expect(screen.getByText('Nov 10')).toBeInTheDocument()
  expect(screen.queryByText(/Nov 8/)).toBeNull()
  expect(screen.getByText('ETA Nov 9')).toBeInTheDocument()
})

it('groups Working tickets by who they wait for, a shared status said once on the heading', () => {
  screenMatches(() => false)
  const rows = [
    boardRow('MDP-1', 'Review one', 'inProgress', 'Code Review'),
    boardRow('MDP-2', 'Mine', 'inProgress', 'In Progress'),
    boardRow('MDP-3', 'Review two', 'inProgress', 'Code Review'),
    boardRow('MDP-4', 'Fresh', 'new', 'To Do'),
  ]
  const review = { stage: 'review', waitsFor: 'reviewer', days: 40 } as const
  const props = {
    language: 'en' as const,
    onAction: vi.fn(),
    work: {
      ...work({}),
      stages: {
        'MDP-1': review,
        'MDP-2': { stage: 'code', waitsFor: 'you', days: null } as const,
        'MDP-3': review,
      },
    },
  }
  const { unmount } = renderWithQuery(<BoardTable rows={rows} view="working" {...props} />)
  const lines = screen.getAllByRole('row').map((row) => row.textContent)
  expect(lines.map((line) => /^(Waiting|Not started|MDP-\d)/.exec(line)?.[0] ?? 'head')).toEqual([
    'head',
    'Waiting', // for you
    'MDP-2',
    'Not started',
    'MDP-4',
    'Waiting', // for a review
    'MDP-1',
    'MDP-3',
  ])
  expect(screen.getByText('Waiting for a review (2)')).toBeInTheDocument()
  expect(screen.getAllByText('Code Review')).toHaveLength(1)
  expect(screen.getAllByText('40d')).toHaveLength(2)
  expect(screen.queryByRole('columnheader', { name: 'Status' })).toBeNull()
  unmount()

  renderWithQuery(<BoardTable rows={rows} view="done" {...props} />)
  expect(screen.queryByText('Waiting for a review (2)')).toBeNull()
  expect(screen.getAllByText('Code Review')).toHaveLength(2)
})

it('tickets of one group with different statuses each keep their own', () => {
  const review = { stage: 'review', waitsFor: 'reviewer', days: null } as const
  renderWithQuery(
    <BoardTable
      rows={[
        boardRow('MDP-1', 'a', 'inProgress', 'Code Review'),
        boardRow('MDP-2', 'b', 'inProgress', 'Merging'),
      ]}
      view="working"
      language="en"
      onAction={vi.fn()}
      work={{ ...work({}), stages: { 'MDP-1': review, 'MDP-2': review } }}
    />,
  )
  expect(screen.getByRole('columnheader', { name: 'Status' })).toBeInTheDocument()
  expect(screen.getByText('Code Review')).toBeInTheDocument()
  expect(screen.getByText('Merging')).toBeInTheDocument()
  expect(screen.queryByRole('columnheader', { name: 'Waited' })).toBeNull()
})

it('a sub-task names its parent, with a link to it in Jira', () => {
  const child = boardRow('MDP-101', 'A child')
  renderWithQuery(
    <BoardTable
      rows={[
        { ...child, ticket: { ...child.ticket, parentKey: 'MDP-100' } },
        boardRow('MDP-7', 'b'),
      ]}
      view="working"
      language="en"
      onAction={vi.fn()}
    />,
  )
  expect(screen.getAllByRole('link')).toHaveLength(1)
  expect(screen.getByRole('link', { name: 'part of MDP-100' })).toHaveAttribute(
    'href',
    'https://example.atlassian.net/browse/MDP-100',
  )
})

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
  for (const index of [0, 2, 3, 4, 5]) {
    expect(headers[index]).toHaveClass('text-center')
    // A short label ("Priority", "Ưu tiên") stays on one line instead of breaking in two.
    expect(headers[index]).toHaveClass('whitespace-nowrap')
    expect(cells[index]).toHaveClass('text-center')
  }
  expect(headers[1]).not.toHaveClass('text-center')
  expect(cells[1]).not.toHaveClass('text-center')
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

it('no priority anywhere leaves that column out, and a smaller screen puts both dates in one', () => {
  screenMatches((query) => query.includes('1279'))
  renderWithQuery(
    <BoardTable
      rows={[boardRow('MDP-1', 'A summary')]}
      view="working"
      language="en"
      onAction={vi.fn()}
    />,
  )
  const headers = screen.getAllByRole('columnheader').map((header) => header.textContent)
  expect(headers).toEqual(['Key', 'Summary', 'Status', 'Due / ETA', 'Actions'])
})

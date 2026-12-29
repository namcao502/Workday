import { cleanup, screen } from '@testing-library/react'
import type { BoardRow } from '@workmate/core'
import { afterEach, expect, it, vi } from 'vitest'
import { boardOf, boardRow, ticketPr, workView } from '../board/workTestSupport.js'
import { jsonResponse, renderWithQuery, stubFetch } from '../testSupport.js'
import { TicketInfoBar, ticketFacts } from './TicketInfoBar.js'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function rowWith(changes: { dueDate?: string; eta?: string; timeSpentSeconds?: number }) {
  const base = boardRow('MDP-1', 'Fix the thing')
  return { ...base, ticket: { ...base.ticket, ...changes } }
}

it('ticketFacts lists the status, then due, ETA and logged time when set', () => {
  const texts = (row: BoardRow) =>
    ticketFacts(row).map((fact) =>
      fact.label === null ? fact.value : `${fact.label} ${fact.value}`,
    )
  expect(texts(boardRow('MDP-1', 'x'))).toEqual(['In Progress'])
  expect(
    texts(rowWith({ dueDate: '2026-11-13', eta: '2026-11-12', timeSpentSeconds: 9000 })),
  ).toEqual(['In Progress', 'Due Nov 13', 'ETA Nov 12', 'Logged 2.5h'])
})

it('ticketFacts colors the status by its category, an overdue due date red and a near ETA orange', () => {
  const base = rowWith({ dueDate: '2026-11-13', eta: '2026-11-14' })
  const row: BoardRow = {
    ...base,
    dueUrgency: 'overdue',
    etaUrgency: 'dueSoon',
    ticket: { ...base.ticket, statusCategory: 'indeterminate' },
  }
  expect(ticketFacts(row).map((fact) => fact.className)).toEqual([
    'font-medium text-info',
    'font-medium text-danger',
    'font-medium text-warning',
  ])
})

it('the info bar shows the key, summary and facts of the ticket tab', async () => {
  stubFetch((url) =>
    jsonResponse(
      url === '/api/board'
        ? boardOf([boardRow('MDP-1', 'Fix the thing')])
        : url === '/api/work'
          ? workView({ readyToTest: { 'MDP-1': ['Ready to Test'] } })
          : {},
    ),
  )
  renderWithQuery(<TicketInfoBar ticketKey="MDP-1" />)
  expect(await screen.findByText('Fix the thing')).toBeInTheDocument()
  expect(screen.getByText('MDP-1')).toBeInTheDocument()
  expect(screen.getByText('In Progress')).toBeInTheDocument()
  expect(await screen.findByRole('button', { name: 'Ready to Test' })).toBeInTheDocument()
})

it('opens on a server from before the dev deploys, which sends none', async () => {
  // JSON leaves an undefined field out
  const oldWork = { ...workView({ prs: { 'MDP-1': [ticketPr('main')] } }), deploys: undefined }
  stubFetch((url) =>
    jsonResponse(
      url === '/api/board'
        ? boardOf([boardRow('MDP-1', 'Fix the thing')])
        : url === '/api/work'
          ? oldWork
          : {},
    ),
  )
  renderWithQuery(<TicketInfoBar ticketKey="MDP-1" />)
  expect(await screen.findByText('PR 1')).toBeInTheDocument()
})

function showDelivery(work: Parameters<typeof workView>[0]) {
  stubFetch((url) =>
    jsonResponse(
      url === '/api/board'
        ? boardOf([boardRow('MDP-1', 'Fix the thing')])
        : url === '/api/work'
          ? workView(work)
          : {},
    ),
  )
  renderWithQuery(<TicketInfoBar ticketKey="MDP-1" />)
}

it('tells a build still running, and nothing of one that ended', async () => {
  showDelivery({ prs: { 'MDP-1': [ticketPr('main', { build: 'running' })] } })
  expect(await screen.findByText('Build running')).toBeInTheDocument()
  cleanup()
  showDelivery({ prs: { 'MDP-1': [ticketPr('main', { build: 'succeeded' })] } })
  expect(await screen.findByText('PR 1')).toBeInTheDocument()
  expect(screen.queryByText('Build running')).toBeNull()
})

it('tells how far the dev deploy got; a failed one links to its build', async () => {
  const mergedAt = '2026-12-28T01:00:00Z'
  showDelivery({ deploys: { 'MDP-1': { state: 'deployed', mergedAt, failedBuild: null } } })
  expect(await screen.findByText('On dev')).toBeInTheDocument()
  cleanup()
  const failedBuild = {
    buildId: 7,
    pipelineName: 'api-dev',
    repository: 'api',
    sourceVersion: 'abc',
    queuedAt: mergedAt,
    completed: true,
    succeeded: false,
    url: 'https://ado.example/build/7',
  }
  showDelivery({ deploys: { 'MDP-1': { state: 'failed', mergedAt, failedBuild } } })
  expect(await screen.findByRole('link', { name: 'Dev deploy failed' })).toHaveAttribute(
    'href',
    failedBuild.url,
  )
})

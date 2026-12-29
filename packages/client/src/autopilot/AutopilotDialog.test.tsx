import { fireEvent, screen, waitFor } from '@testing-library/react'
import type { AutopilotView } from '@workmate/core'
import { afterEach, expect, it, vi } from 'vitest'
import { jsonResponse, renderWithQuery, settingsView, stubFetch } from '../testSupport.js'
import { AutopilotDialog } from './AutopilotDialog.js'

const VIEW: AutopilotView = {
  requests: [
    {
      id: 1,
      ticketKey: 'MDP-1',
      action: 'refreshConflict',
      at: '2026-12-21T09:00:00Z',
      status: 'asked',
    },
    {
      id: 2,
      ticketKey: 'MDP-2',
      action: 'refreshBehind',
      at: '2026-12-21T09:00:00Z',
      status: 'queued',
    },
  ],
  log: [
    { ticketKey: 'MDP-3', action: 'refreshBehind', at: '2026-12-21T08:00:00Z', decision: 'ran' },
  ],
}

afterEach(() => {
  vi.unstubAllGlobals()
})

function stub(choiceStatus = 200) {
  return stubFetch((url) => {
    if (url.startsWith('/api/settings')) {
      return jsonResponse(settingsView())
    }
    if (url.includes('/requests/')) {
      return jsonResponse(
        choiceStatus === 200 ? { ...VIEW, requests: [VIEW.requests[1]] } : { error: 'gone' },
        choiceStatus,
      )
    }
    return jsonResponse(VIEW)
  })
}

it('lists what waits and the log; only an asked request has buttons', async () => {
  stub()
  renderWithQuery(<AutopilotDialog onClose={() => undefined} />)

  expect(await screen.findByText('pr-refresh: a PR has a conflict')).toBeTruthy()
  expect(screen.getAllByRole('button', { name: 'Approve' })).toHaveLength(1)
  expect(screen.getByText('Runs once the hourly limit has room.')).toBeTruthy()
  expect(screen.getByText('Ran')).toBeTruthy()
  expect(screen.getByText('MDP-3')).toBeTruthy()
})

it('approve posts the choice and shows the new list', async () => {
  const fetchMock = stub()
  renderWithQuery(<AutopilotDialog onClose={() => undefined} />)

  fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))

  await waitFor(() => {
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
  })
  expect(fetchMock.mock.calls.map(([url]) => url)).toContain('/api/autopilot/requests/1/approve')
})

it('says so when the request is no longer waiting', async () => {
  stub(404)
  renderWithQuery(<AutopilotDialog onClose={() => undefined} />)

  fireEvent.click(await screen.findByRole('button', { name: 'Skip' }))

  expect(await screen.findByText('That request is no longer waiting.')).toBeTruthy()
})

it('shows the repo of a worktree action, the day of a log, a failed build as a PR link', async () => {
  stubFetch((url) =>
    url.startsWith('/api/settings')
      ? jsonResponse(settingsView())
      : jsonResponse({
          requests: [
            {
              id: 1,
              ticketKey: 'MDP-1',
              action: 'pushBranch',
              detail: 'C:/Project/Portal-Angular/.claude/worktrees/MDP-1',
              at: '2026-12-21T09:00:00Z',
              status: 'asked',
            },
          ],
          log: [
            {
              ticketKey: 'MDP-2',
              action: 'fixBuild',
              detail: 'https://ado/pr/2',
              at: '2026-12-21T08:00:00Z',
              decision: 'failed',
            },
            {
              ticketKey: '2026-12-21',
              action: 'logDay',
              detail: 'MDP-1,MDP-2',
              at: '2026-12-21T08:00:00Z',
              decision: 'done',
            },
          ],
        }),
  )
  renderWithQuery(<AutopilotDialog onClose={() => undefined} />)

  expect(await screen.findByText('(Portal-Angular)')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Open the PR' })).toHaveAttribute(
    'href',
    'https://ado/pr/2',
  )
  expect(screen.getByText('(MDP-1, MDP-2)')).toBeInTheDocument()
  expect(screen.getByText('Failed')).toBeInTheDocument()
})

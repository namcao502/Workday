import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { jsonResponse, renderWithQuery, stubFetch } from '../testSupport.js'
import { BranchStatus } from './BranchStatus.js'

afterEach(() => {
  vi.unstubAllGlobals()
})

const fetchCalls = (mock: ReturnType<typeof stubFetch>): number =>
  mock.mock.calls.filter(([url]) => url === '/api/workspace/sessions/MDP-1/git-fetch').length

it('shows the commits to pull and to push, fetches on open and again on the button', async () => {
  const fetchMock = stubFetch(() => jsonResponse({ ok: true }))
  renderWithQuery(
    <BranchStatus session="MDP-1" branch="MDP-1" ahead={1} behind={2} added={5} removed={3} />,
  )

  expect(screen.getByText('2 to pull')).toBeInTheDocument()
  expect(screen.getByText('1 to push')).toBeInTheDocument()
  expect(screen.getByText('+5')).toBeInTheDocument()
  expect(screen.getByText('-3')).toBeInTheDocument()
  await waitFor(() => {
    expect(fetchCalls(fetchMock)).toBe(1)
  })
  const button = screen.getByRole('button', { name: 'Fetch' })
  await waitFor(() => {
    expect(button).not.toBeDisabled()
  })

  fireEvent.click(button)
  await waitFor(() => {
    expect(fetchCalls(fetchMock)).toBe(2)
  })
})

it('says when the branch is level, or not on the remote yet', () => {
  stubFetch(() => jsonResponse({ ok: true }))
  const { unmount } = renderWithQuery(
    <BranchStatus session="MDP-1" branch="MDP-1" ahead={0} behind={0} added={0} removed={0} />,
  )
  expect(screen.getByText('0 to pull')).toBeInTheDocument()
  expect(screen.getByText('0 to push')).toBeInTheDocument()
  unmount()

  renderWithQuery(
    <BranchStatus
      session="MDP-1"
      branch="MDP-1"
      ahead={null}
      behind={null}
      added={0}
      removed={0}
    />,
  )
  expect(screen.getByText('Not on the remote yet')).toBeInTheDocument()
})

it('tells when the fetch failed', async () => {
  stubFetch(() => jsonResponse({ error: 'x' }, 500))
  renderWithQuery(
    <BranchStatus session="MDP-1" branch="MDP-1" ahead={0} behind={0} added={0} removed={0} />,
  )

  expect(await screen.findByText('Could not fetch the branch.')).toBeInTheDocument()
})

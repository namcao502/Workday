import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { TeamsAnalysis, TeamsAnalysisView } from '@workday/core'
import { afterEach, expect, it, vi } from 'vitest'
import { jsonResponse, renderWithQuery, stubFetch } from '../../testSupport.js'
import { TeamsAnalysisPanel } from './TeamsAnalysisPanel.js'

afterEach(() => {
  vi.unstubAllGlobals()
})

const ANALYSIS: TeamsAnalysis = {
  issues: [
    { text: 'Column is wrong', status: 'open' },
    { text: 'Typo', status: 'fixed' },
  ],
  diagnosis: 'The SP misses a join',
  nextStep: 'Fix the join',
  replies: ['da e fix r a', 'e check lai nha a'],
}

const DONE: TeamsAnalysisView = { kind: 'done', stale: true, analysis: ANALYSIS }

function renderPanel(onUseReply = vi.fn()) {
  renderWithQuery(
    <TeamsAnalysisPanel
      ticket="MDP-1"
      conversationId="c1"
      lastMessageId="m9"
      session="MDP-1"
      waitingLine="QC is waiting since 3:05 PM"
      onUseReply={onUseReply}
    />,
  )
  return onUseReply
}

it('starts collapsed to its summary line, opens the details beside the thread, and loads a reply', async () => {
  localStorage.clear()
  stubFetch(() => jsonResponse(DONE))
  const onUseReply = renderPanel()
  expect(await screen.findByText(/Claude: 2 issue\(s\), 1 open/)).toBeInTheDocument()
  expect(screen.getByText(/New messages since this analysis/)).toBeInTheDocument()
  expect(screen.getByText(/QC is waiting since 3:05 PM/)).toBeInTheDocument()
  expect(screen.queryByText('The SP misses a join')).not.toBeInTheDocument()
  // The result reads first, the action that refreshes it comes after.
  const summary = screen.getByRole('status')
  const analyze = screen.getByRole('button', { name: 'Analyze again' })
  expect(summary.compareDocumentPosition(analyze) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  // The whole summary line is the toggle, not just its chevron.
  fireEvent.click(screen.getByRole('button', { name: /Claude: 2 issue\(s\), 1 open/ }))
  // The details float over the thread's right side, so the reply box keeps its place.
  const details = screen.getByTestId('teams-analysis-details')
  expect(within(details).getByText('The SP misses a join')).toBeInTheDocument()
  expect(details).toHaveClass('absolute', 'overflow-y-auto')
  fireEvent.click(within(details).getByRole('button', { name: 'da e fix r a' }))
  expect(onUseReply).toHaveBeenCalledWith('da e fix r a')
  fireEvent.click(within(details).getByRole('button', { name: 'Close' }))
  expect(screen.queryByTestId('teams-analysis-details')).not.toBeInTheDocument()
  // Not remembered: coming back to the ticket shows the thread, not the panel over it.
  fireEvent.click(screen.getByRole('button', { name: /Claude: 2 issue\(s\), 1 open/ }))
  cleanup()
  renderPanel()
  expect(await screen.findByText(/Claude: 2 issue\(s\), 1 open/)).toBeInTheDocument()
  expect(screen.queryByTestId('teams-analysis-details')).not.toBeInTheDocument()
})

it('opens by itself once an analysis it watched running is done', async () => {
  localStorage.clear()
  let view: TeamsAnalysisView = { kind: 'running' }
  stubFetch(() => jsonResponse(view))
  renderPanel()
  expect(await screen.findByText(/Claude is analyzing/)).toBeInTheDocument()
  view = DONE
  expect(await screen.findByText('The SP misses a join', {}, { timeout: 5000 })).toBeInTheDocument()
})

it('Analyze sends the main point and the session, and says why a start was refused', async () => {
  const fetchMock = stubFetch((url, init) => {
    if (init?.method === 'POST') {
      return jsonResponse({ ok: false, error: { code: 'claudeNotRunning' } })
    }
    return jsonResponse({ kind: 'none' } satisfies TeamsAnalysisView)
  })
  renderPanel()
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'fixed already' } })
  fireEvent.click(screen.getByRole('button', { name: 'Analyze again' }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith('/api/teams/MDP-1/analyze', {
      method: 'POST',
      headers: expect.objectContaining({ 'Content-Type': 'application/json' }) as unknown,
      body: JSON.stringify({ conversationId: 'c1', mainPoint: 'fixed already', session: 'MDP-1' }),
    })
  })
  expect(await screen.findByRole('alert')).toBeInTheDocument()
})

it('asks for the status with the session, so the server can hand a new message to a free Claude', async () => {
  const fetchMock = stubFetch(() => jsonResponse({ kind: 'running' } satisfies TeamsAnalysisView))
  renderPanel()
  await waitFor(() => {
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      '/api/teams/MDP-1/analysis?conversation=c1&last=m9&session=MDP-1',
    )
  })
})

it('folded, it says in a short line where things stand: the next step, else the diagnosis', async () => {
  localStorage.clear()
  stubFetch(() => jsonResponse(DONE))
  renderPanel()
  const gist = await screen.findByTestId('teams-analysis-gist')
  expect(gist).toHaveTextContent('Next step: Fix the join')
  fireEvent.click(screen.getByRole('button', { name: /Claude: 2 issue\(s\), 1 open/ }))
  // Open, the details float beside the thread; the short line stays in the column.
  expect(screen.getByTestId('teams-analysis-details')).toBeInTheDocument()
  expect(screen.getByTestId('teams-analysis-gist')).toBeInTheDocument()
  cleanup()
  localStorage.clear()
  const noStep: TeamsAnalysisView = {
    kind: 'done',
    stale: false,
    analysis: { ...ANALYSIS, nextStep: '' },
  }
  stubFetch(() => jsonResponse(noStep))
  renderPanel()
  expect(await screen.findByTestId('teams-analysis-gist')).toHaveTextContent(
    'Diagnosis: The SP misses a join',
  )
  localStorage.clear()
})

it('a phone keeps one line in the pane and opens the analysis in a sheet from below', async () => {
  localStorage.clear()
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('max-width'),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }))
  stubFetch(() => jsonResponse(DONE))
  const onUseReply = renderPanel()
  const line = await screen.findByRole('button', { name: /Claude: 2 issue\(s\), 1 open/ })
  expect(screen.queryByText('The SP misses a join')).not.toBeInTheDocument()
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()

  fireEvent.click(line)
  const sheet = await screen.findByRole('dialog')
  expect(within(sheet).getByText('The SP misses a join')).toBeInTheDocument()
  expect(within(sheet).getByRole('textbox')).toBeInTheDocument()
  fireEvent.click(within(sheet).getByRole('button', { name: 'da e fix r a' }))
  expect(onUseReply).toHaveBeenCalledWith('da e fix r a')
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

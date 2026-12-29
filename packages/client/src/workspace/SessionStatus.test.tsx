import { fireEvent, screen, waitFor } from '@testing-library/react'
import type { ChatView } from '@workmate/core'
import { afterEach, expect, it, vi } from 'vitest'
import { jsonResponse, renderWithQuery, stubFetch } from '../testSupport.js'
import { readTab, SHOW_CHANGES_EVENT } from './paneTabs.js'
import { SessionStatus } from './SessionStatus.js'

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

const MODELS = ['opus', 'sonnet'].map((value) => ({
  value,
  label: value === 'opus' ? 'Opus' : 'Sonnet',
  description: '',
  resolved: `claude-${value}-5-6`,
  efforts: ['low', 'high'] as const,
}))

function chat(overrides: Partial<ChatView> = {}): ChatView {
  return {
    messages: [],
    hasMore: false,
    working: false,
    background: [],
    stopHooks: 0,
    updatingTo: null,
    requests: [],
    running: false,
    mode: 'default',
    model: 'claude-opus-5-6',
    effort: null,
    waiting: [],
    contextTokens: 75_500,
    branch: 'MDP-1',
    added: 905,
    removed: 44,
    ahead: 2,
    behind: 0,
    usage: null,
    catalog: { models: MODELS, commands: [] },
    ...overrides,
  }
}

function show(overrides: Partial<ChatView> = {}, onDetails = vi.fn()) {
  const fetchMock = stubFetch(() => jsonResponse({ ok: true }))
  renderWithQuery(
    <SessionStatus session="MDP-1" tabId="MDP-1" chat={chat(overrides)} onDetails={onDetails} />,
  )
  return { fetchMock, onDetails }
}

it('names the branch and the model; the branch opens the settings, which hold the rest', () => {
  const { onDetails } = show()
  fireEvent.click(screen.getByRole('button', { name: /MDP-1.*2 to push/ }))
  expect(onDetails).toHaveBeenCalledOnce()
  expect(screen.getByRole('button', { name: 'Model: Opus' })).toBeInTheDocument()
  expect(screen.getAllByRole('button')).toHaveLength(3) // with the changed lines
})

it('shows the context and the plan usage only once they run high', () => {
  show({ usage: { contextPercent: 69, usage: { percent: 92, resetsAt: null } } })
  expect(screen.queryByRole('button', { name: /^Context/ })).toBeNull()
  expect(screen.getByRole('button', { name: 'Usage: 92%' })).toBeInTheDocument()
  expect(screen.getByText('92%')).toHaveClass('text-danger')
})

it('picks a model right there', async () => {
  const { fetchMock } = show()
  fireEvent.click(screen.getByRole('button', { name: 'Model: Opus' }))
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'Sonnet' }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/MDP-1/model'),
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ model: 'sonnet' }) }),
    )
  })
})

it('the model waits for the turn; an unknown branch and no changes show nothing', () => {
  show({ working: true, branch: null, added: 0, removed: 0 })
  expect(screen.getByRole('button', { name: 'Model: Opus' })).toBeDisabled()
  expect(screen.queryByRole('button', { name: /See the changes/ })).toBeNull()
  expect(screen.queryByRole('button', { name: /to push/ })).toBeNull()
})

it('the changed lines open Changes of the tab', () => {
  const heard = vi.fn()
  window.addEventListener(SHOW_CHANGES_EVENT, heard)
  show()
  fireEvent.click(screen.getByRole('button', { name: 'See the changes: +905 -44' }))
  window.removeEventListener(SHOW_CHANGES_EVENT, heard)
  expect(heard).toHaveBeenCalledOnce()
  expect(readTab('MDP-1', true)).toBe('changes')
})

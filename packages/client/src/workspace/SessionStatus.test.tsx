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

it('names the branch, model, effort and context; the context opens the settings', () => {
  const { onDetails } = show()
  expect(screen.getByRole('button', { name: /MDP-1.*2 to push/ })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Model: Opus' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Effort: Default effort' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Context: 75.5K' }))
  expect(onDetails).toHaveBeenCalledOnce()
})

it('shows the plan usage once Claude reported it, colored when it runs low', () => {
  show({ usage: { contextPercent: 7.2, usage: { percent: 92, resetsAt: null } } })
  expect(screen.getByRole('button', { name: 'Context: 7%' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /: 92%$/ })).toBeInTheDocument()
  expect(screen.getByText('92%')).toHaveClass('text-danger')
  expect(screen.getByText('7%')).not.toHaveClass('text-danger')
})

it('picks a model and an effort right there', async () => {
  const { fetchMock } = show()
  const sent = (path: string, body: object) => {
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining(path),
      expect.objectContaining({ method: 'POST', body: JSON.stringify(body) }),
    )
  }
  fireEvent.click(screen.getByRole('button', { name: 'Model: Opus' }))
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'Sonnet' }))
  await waitFor(() => {
    sent('/MDP-1/model', { model: 'sonnet' })
  })
  fireEvent.click(screen.getByRole('button', { name: /^Effort/ }))
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'High' }))
  await waitFor(() => {
    sent('/MDP-1/effort', { effort: 'high' })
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

import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { jsonResponse, renderWithQuery, stubFetch } from '../testSupport.js'
import { SessionName } from './SessionName.js'

afterEach(() => {
  vi.unstubAllGlobals()
})

function show(title: string | null, named: boolean) {
  const fetchMock = stubFetch(() =>
    jsonResponse({
      configured: true,
      tabs: [],
      starting: [],
      recentFolders: [],
      sessions: [{ name: 'claude', running: false, working: false, wait: null, title, named }],
    }),
  )
  const run = vi.fn(async (action: () => Promise<void>) => {
    await action().catch(() => undefined)
    return true
  })
  renderWithQuery(<SessionName session="claude" run={run} />)
  return fetchMock
}

it('hints the chat title and saves a typed name', async () => {
  const fetchMock = show('Fix the CI', false)
  const field = await screen.findByPlaceholderText('Fix the CI')
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  fireEvent.change(field, { target: { value: ' Mine ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/sessions/claude/name'),
      expect.objectContaining({ body: JSON.stringify({ name: 'Mine' }) }),
    )
  })
})

it('a given name can go back to the chat title', async () => {
  const fetchMock = show('Mine', true)
  fireEvent.click(await screen.findByRole('button', { name: "Use the chat's title" }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/sessions/claude/name'),
      expect.objectContaining({ body: JSON.stringify({ name: '' }) }),
    )
  })
})

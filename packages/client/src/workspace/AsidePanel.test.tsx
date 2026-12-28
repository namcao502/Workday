import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { jsonResponse, renderWithQuery, stubFetch } from '../testSupport.js'
import { AsidePanel } from './AsidePanel.js'
import { asideQuestion, askBeside, clearAside, isAsideKey, setAsideOpen } from './asideStore.js'

beforeEach(() => {
  clearAside('s')
  setAsideOpen('s', true)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function ask(question: string): void {
  fireEvent.change(screen.getByRole('textbox'), { target: { value: question } })
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' })
}

it('asks, shows the answer, and sends it along with the next question', async () => {
  const fetchMock = stubFetch(() => jsonResponse({ ok: true, answer: 'Since Monday.' }))
  const onUse = vi.fn()
  renderWithQuery(<AsidePanel session="s" onUse={onUse} onClosed={vi.fn()} />)
  ask('since when?')
  expect(await screen.findByText('Since Monday.')).toBeInTheDocument()
  expect(screen.getByRole('textbox')).toHaveValue('')
  fireEvent.click(screen.getByRole('button', { name: 'Quote in the chat' }))
  expect(onUse).toHaveBeenCalledWith('Since Monday.')
  ask('why?')
  await waitFor(() => {
    expect(fetchMock).toHaveBeenLastCalledWith(
      expect.stringContaining('/sessions/s/aside'),
      expect.objectContaining({
        body: JSON.stringify({
          question: 'why?',
          history: [{ question: 'since when?', response: 'Since Monday.' }],
        }),
      }),
    )
  })
  expect(await screen.findAllByText('Since Monday.')).toHaveLength(2)
})

it('a failed question says why and is back in the box', async () => {
  stubFetch(() => jsonResponse({ ok: false, error: { code: 'asideFailed' } }, 409))
  renderWithQuery(<AsidePanel session="s" onUse={vi.fn()} onClosed={vi.fn()} />)
  ask('why?')
  expect(await screen.findByRole('alert')).toHaveTextContent('Claude gave no answer; try again')
  expect(screen.getByRole('textbox')).toHaveValue('why?')
})

it('Esc closes it and keeps the answers for the next time', async () => {
  stubFetch(() => jsonResponse({ ok: true, answer: 'Yes.' }))
  const onClosed = vi.fn()
  renderWithQuery(<AsidePanel session="s" onUse={vi.fn()} onClosed={onClosed} />)
  await act(async () => {
    await askBeside('s', 'done?')
  })
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' })
  expect(onClosed).toHaveBeenCalledOnce()
  expect(screen.queryByRole('textbox')).toBeNull()
  act(() => {
    setAsideOpen('s', true)
  })
  expect(screen.getByText('Yes.')).toBeInTheDocument()
})

it('reads /btw and the shortcut', () => {
  expect(asideQuestion('/btw why this?')).toBe('why this?')
  expect(asideQuestion(' /btw ')).toBe('')
  expect(asideQuestion('/btwx')).toBeNull()
  expect(asideQuestion('see /btw')).toBeNull()
  expect(isAsideKey(new KeyboardEvent('keydown', { key: ';', ctrlKey: true }))).toBe(true)
  expect(isAsideKey(new KeyboardEvent('keydown', { key: ';' }))).toBe(false)
})

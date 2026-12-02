import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it } from 'vitest'
import { openShortcuts } from './shortcuts.js'
import { ShortcutsHost } from './ShortcutsHost.js'

it('? opens the shortcut list, grouped, and Escape closes it', async () => {
  render(<ShortcutsHost />)
  fireEvent.keyDown(window, { key: '?', shiftKey: true })
  const dialog = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' })
  expect(dialog).toHaveTextContent('Go to the next Claude session waiting on you')
  expect(screen.getByRole('heading', { name: 'Claude chat' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Teams message' })).toBeInTheDocument()
  fireEvent.keyDown(dialog, { key: 'Escape' })
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

it('a ? typed in a text field stays text', () => {
  render(
    <>
      <input aria-label="Search" />
      <ShortcutsHost />
    </>,
  )
  const input = screen.getByRole('textbox', { name: 'Search' })
  input.focus()
  fireEvent.keyDown(input, { key: '?', shiftKey: true })
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('a ? with Ctrl or Alt is not the shortcut', () => {
  render(<ShortcutsHost />)
  fireEvent.keyDown(window, { key: '?', shiftKey: true, ctrlKey: true })
  fireEvent.keyDown(window, { key: '?', shiftKey: true, altKey: true })
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('openShortcuts opens it from a button elsewhere, like the Guide', async () => {
  render(<ShortcutsHost />)
  act(() => {
    openShortcuts()
  })
  expect(await screen.findByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument()
})

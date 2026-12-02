import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { clearUndo, offerUndo, UNDO_MS } from './undo.js'
import { UndoHost } from './UndoHost.js'

afterEach(() => {
  act(() => {
    clearUndo()
  })
  vi.useRealTimers()
})

it('shows the offer and Undo runs it once, then the toast goes', async () => {
  const undo = vi.fn(() => Promise.resolve())
  render(<UndoHost />)
  act(() => {
    offerUndo('MDP-1 dismissed', undo)
  })
  expect(screen.getByText('MDP-1 dismissed')).toBeInTheDocument()
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await Promise.resolve()
  })
  expect(undo).toHaveBeenCalledTimes(1)
  expect(screen.queryByText('MDP-1 dismissed')).toBeNull()
})

it('goes by itself after the undo window', () => {
  vi.useFakeTimers()
  render(<UndoHost />)
  act(() => {
    offerUndo('MDP-1 dismissed', () => Promise.resolve())
  })
  act(() => {
    vi.advanceTimersByTime(UNDO_MS)
  })
  expect(screen.queryByText('MDP-1 dismissed')).toBeNull()
})

it('stays while the pointer is on it', () => {
  vi.useFakeTimers()
  render(<UndoHost />)
  act(() => {
    offerUndo('MDP-1 dismissed', () => Promise.resolve())
  })
  fireEvent.mouseEnter(screen.getByRole('status'))
  act(() => {
    vi.advanceTimersByTime(UNDO_MS * 2)
  })
  expect(screen.getByText('MDP-1 dismissed')).toBeInTheDocument()
  fireEvent.mouseLeave(screen.getByRole('status'))
  act(() => {
    vi.advanceTimersByTime(UNDO_MS)
  })
  expect(screen.queryByText('MDP-1 dismissed')).toBeNull()
})

it('a newer offer replaces the older one', () => {
  render(<UndoHost />)
  act(() => {
    offerUndo('MDP-1 dismissed', () => Promise.resolve())
    offerUndo('MDP-2 marked done', () => Promise.resolve())
  })
  expect(screen.queryByText('MDP-1 dismissed')).toBeNull()
  expect(screen.getByText('MDP-2 marked done')).toBeInTheDocument()
})

it('a failed undo says so instead of vanishing', async () => {
  render(<UndoHost />)
  act(() => {
    offerUndo('MDP-1 dismissed', () => Promise.reject(new Error('offline')))
  })
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await Promise.resolve()
  })
  expect(await screen.findByText('Could not undo')).toBeInTheDocument()
})

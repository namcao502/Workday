import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { ConfirmDialog } from './ConfirmDialog.js'

it('ConfirmDialog confirms and cancels', () => {
  const onConfirm = vi.fn()
  const onCancel = vi.fn()
  render(
    <ConfirmDialog
      message="Sure?"
      confirmLabel="Delete"
      onConfirm={onConfirm}
      onCancel={onCancel}
    />,
  )
  const dialog = screen.getByRole('dialog')
  expect(dialog).toHaveTextContent('Sure?')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
  expect(onConfirm).toHaveBeenCalledTimes(1)
  fireEvent.keyDown(dialog, { key: 'Escape' })
  expect(onCancel).toHaveBeenCalledTimes(1)
})

it('a non-destructive confirm uses the primary button, a destructive one the danger button', () => {
  const { unmount } = render(
    <ConfirmDialog
      message="Take it?"
      confirmLabel="Take"
      tone="primary"
      onConfirm={vi.fn()}
      onCancel={vi.fn()}
    />,
  )
  expect(screen.getByRole('button', { name: 'Take' })).toHaveClass('button--primary')
  unmount()
  render(
    <ConfirmDialog message="Sure?" confirmLabel="Delete" onConfirm={vi.fn()} onCancel={vi.fn()} />,
  )
  expect(screen.getByRole('button', { name: 'Delete' })).toHaveClass('button--danger')
})

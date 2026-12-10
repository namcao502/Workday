import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { renderWithQuery } from '../testSupport.js'
import { ContextMenuHost } from './ContextMenuHost.js'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function stubClipboard(text = ''): { writeText: ReturnType<typeof vi.fn> } {
  const writeText = vi.fn(() => Promise.resolve())
  vi.stubGlobal('navigator', {
    clipboard: { writeText, readText: () => Promise.resolve(text) },
  })
  return { writeText }
}

it('replaces the browser menu on a right click and copies a link', async () => {
  const { writeText } = stubClipboard()
  renderWithQuery(
    <>
      <a href="https://example.com/x">link</a>
      <ContextMenuHost />
    </>,
  )
  const notCancelled = fireEvent.contextMenu(screen.getByText('link'))
  expect(notCancelled).toBe(false)
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Copy link' }))
  await waitFor(() => {
    expect(writeText).toHaveBeenCalledWith('https://example.com/x')
  })
  expect(screen.queryByRole('menu')).not.toBeInTheDocument()
})

it('leaves Shift+right click to the browser', () => {
  renderWithQuery(
    <>
      <p>text</p>
      <ContextMenuHost />
    </>,
  )
  expect(fireEvent.contextMenu(screen.getByText('text'), { shiftKey: true })).toBe(true)
  expect(screen.queryByRole('menu')).not.toBeInTheDocument()
})

it('pastes into the field at the caret it had when the menu opened', async () => {
  stubClipboard('XY')
  const exec = vi.fn(() => true)
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- the edit API the menu drives
  document.execCommand = exec
  renderWithQuery(
    <>
      <input aria-label="field" defaultValue="abcd" />
      <ContextMenuHost />
    </>,
  )
  const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'field' })
  field.setSelectionRange(2, 2)
  fireEvent.contextMenu(field)
  expect(screen.queryByRole('menuitem', { name: 'Cut' })).not.toBeInTheDocument()
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Paste' }))
  await waitFor(() => {
    expect(exec).toHaveBeenCalledWith('insertText', false, 'XY')
  })
  expect(document.activeElement).toBe(field)
  expect(field.selectionStart).toBe(2)
})

it('says so when an item fails', async () => {
  vi.stubGlobal('navigator', {
    clipboard: { writeText: () => Promise.reject(new Error('denied')) },
  })
  renderWithQuery(
    <>
      <a href="https://example.com/x">link</a>
      <ContextMenuHost />
    </>,
  )
  fireEvent.contextMenu(screen.getByText('link'))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Copy link' }))
  expect(await screen.findByText('Could not do that: denied')).toBeInTheDocument()
})

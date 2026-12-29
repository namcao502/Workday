import { act, fireEvent, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { jsonResponse, renderWithQuery, stubFetch } from '../testSupport.js'
import { notesOf } from './chatNotes.js'
import { FilesView } from './FilesView.js'

it('a tab with no worktree or docs folder says so instead of a blank pane', async () => {
  stubFetch(() => jsonResponse([]))
  renderWithQuery(<FilesView tabId="MDP-1" />)
  expect(await screen.findByText('This tab has no worktree or docs folder yet')).toBeInTheDocument()
})

it('notes a line of the source, and words of the rendered page, for the Claude session', async () => {
  const text = '# Plan\n\nPush at the end\n'
  stubFetch((url) =>
    url.includes('/files/content')
      ? jsonResponse({ kind: 'markdown', text })
      : jsonResponse([
          { id: 'docs', label: 'Docs', root: 'C:/d', paths: ['plan/plan.md'], error: null },
        ]),
  )
  renderWithQuery(<FilesView tabId="MDP-1" session="files-1" />)
  const comment = (value: string): void => {
    const box = within(screen.getByRole('dialog', { name: 'Note' })).getByRole('textbox')
    fireEvent.change(box, { target: { value } })
    fireEvent.keyDown(box, { key: 'Enter' })
  }

  const range = document.createRange()
  range.selectNodeContents(await screen.findByText('Push at the end'))
  window.getSelection()?.removeAllRanges()
  window.getSelection()?.addRange(range)
  act(() => {
    document.dispatchEvent(new Event('selectionchange'))
  })
  fireEvent.click(screen.getByRole('button', { name: 'Note' }))
  comment('ask me first')

  fireEvent.click(screen.getByRole('button', { name: 'Source' }))
  fireEvent.click(screen.getByText('3'))
  comment('which branch?')

  expect(notesOf('files-1')).toEqual([
    { id: 1, where: 'plan/plan.md', passage: 'Push at the end', comment: 'ask me first' },
    { id: 2, where: 'plan/plan.md:3', passage: 'Push at the end', comment: 'which branch?' },
  ])
})

it('comes back to the file, the filter and the view mode it was left with', async () => {
  stubFetch((url) =>
    url.includes('/files/content')
      ? jsonResponse({ kind: 'markdown', text: '# Notes' })
      : jsonResponse([
          { id: 'docs', label: 'Docs', root: 'C:/d', paths: ['a.md', 'b.md'], error: null },
        ]),
  )
  const { unmount } = renderWithQuery(<FilesView tabId="MDP-1" />)
  fireEvent.click(await screen.findByRole('button', { name: 'b.md' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Source' }))
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'b' } })
  unmount()

  renderWithQuery(<FilesView tabId="MDP-1" />)
  expect(await screen.findByRole('button', { name: 'Source', pressed: true })).toBeInTheDocument()
  expect(screen.getByRole('searchbox')).toHaveValue('b')
  expect(screen.queryByRole('button', { name: 'a.md' })).toBeNull()
})

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { jsonResponse, renderWithQuery, stubFetch, stubMatchMedia } from '../testSupport.js'
import { ChangesView } from './ChangesView.js'
import { notesOf } from './chatNotes.js'

async function choose(name: string | RegExp): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
  fireEvent.click(await screen.findByRole('menuitem', { name }))
}

it('Refresh rereads the open diff too, not only the list of changed files', async () => {
  const fetchMock = stubFetch((url) =>
    url.startsWith('/api/workspace/tabs/MDP-1/changes/diff')
      ? jsonResponse({ kind: 'full', original: 'a', modified: 'b' })
      : jsonResponse([
          {
            id: 'wt0',
            label: 'BE - Backend',
            files: [{ path: 'src/app.ts', status: 'modified' }],
            error: null,
          },
        ]),
  )
  const diffReads = (): number =>
    fetchMock.mock.calls.filter(([url]) => url.startsWith('/api/workspace/tabs/MDP-1/changes/diff'))
      .length
  renderWithQuery(<ChangesView tabId="MDP-1" />)
  await waitFor(() => {
    expect(diffReads()).toBe(1)
  })
  await choose('Refresh')
  await waitFor(() => {
    expect(diffReads()).toBe(2)
  })
})

it('a git failure is not also reported as no changes', async () => {
  stubFetch(() =>
    jsonResponse([{ id: 'wt0', label: 'BE - Backend', files: [], error: { code: 'gitFailed' } }]),
  )
  renderWithQuery(<ChangesView tabId="MDP-1" />)
  expect(await screen.findByText('A git command failed')).toBeInTheDocument()
  expect(screen.queryByText('No changes')).not.toBeInTheDocument()
})

it('a tab with no worktree or docs folder says so instead of showing nothing', async () => {
  stubFetch(() => jsonResponse([]))
  renderWithQuery(<ChangesView tabId="MDP-1" />)
  expect(await screen.findByText('This tab has no worktree or docs folder yet')).toBeInTheDocument()
  expect(screen.queryByText('No changes')).not.toBeInTheDocument()
})

it('a click on a line number, or a selection, notes those lines for the Claude session', async () => {
  const group = (id: string, label: string, paths: readonly string[]): unknown => ({
    id,
    label,
    files: paths.map((path) => ({ path, status: 'modified' })),
    error: null,
  })
  stubFetch((url) =>
    url.startsWith('/api/workspace/tabs/MDP-1/changes/diff')
      ? jsonResponse({ kind: 'full', original: 'one\ntwo\n', modified: 'one\nthree\nfour\n' })
      : jsonResponse([group('wt0', 'BE', ['src/app.ts']), group('wt1', 'FE', [])]),
  )
  renderWithQuery(<ChangesView tabId="MDP-1" session="MDP-1~2" />)
  const addComment = (comment: string): void => {
    const box = within(screen.getByRole('dialog', { name: 'Note' })).getByRole('textbox')
    fireEvent.change(box, { target: { value: comment } })
    fireEvent.keyDown(box, { key: 'Enter' })
  }

  const three = (await screen.findByText('three')).closest('tr')
  fireEvent.click(three?.querySelectorAll('.diff-number')[1] as Element)
  addComment('why three?')

  const range = document.createRange()
  range.setStart(screen.getByText('three').firstChild as Node, 2)
  range.setEnd(screen.getByText('four').firstChild as Node, 1)
  window.getSelection()?.removeAllRanges()
  window.getSelection()?.addRange(range)
  act(() => {
    document.dispatchEvent(new Event('selectionchange'))
  })
  expect(screen.queryByRole('button', { name: 'Quote' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Note' }))
  addComment('drop both')

  expect(notesOf('MDP-1~2')).toEqual([
    { id: 1, where: '[BE] src/app.ts:2', passage: 'three', comment: 'why three?' },
    { id: 2, where: '[BE] src/app.ts:2-3', passage: 'three\nfour', comment: 'drop both' },
  ])
  expect(screen.getByText('2 note(s)')).toBeInTheDocument()
})

it('Wide diff hides the chat and the file list, and a second press brings both back', async () => {
  stubFetch((url) =>
    url.startsWith('/api/workspace/tabs/MDP-7/changes/diff')
      ? jsonResponse({ kind: 'full', original: 'a', modified: 'b' })
      : jsonResponse([
          {
            id: 'wt0',
            label: 'BE',
            files: [{ path: 'src/app.ts', status: 'modified' }],
            error: null,
          },
        ]),
  )
  const onWide = vi.fn()
  const { unmount } = renderWithQuery(<ChangesView tabId="MDP-7" onWide={onWide} />)
  await screen.findByRole('button', { name: /src\/app\.ts/ })
  await choose(/^Wide diff/)
  expect(onWide).toHaveBeenLastCalledWith(true)
  unmount()

  renderWithQuery(<ChangesView tabId="MDP-7" chatHidden onWide={onWide} />)
  await screen.findByRole('button', { name: /src\/app\.ts/ })
  await choose('Bring back the chat and the file list')
  expect(onWide).toHaveBeenLastCalledWith(false)
})

it('Only the changed parts folds the rest, opens a fold on a click, and is remembered', async () => {
  localStorage.removeItem('workmate.diff.changesOnly')
  const lines = Array.from({ length: 30 }, (_, index) => `line ${String(index + 1)}`)
  stubFetch((url) =>
    url.startsWith('/api/workspace/tabs/MDP-8/changes/diff')
      ? jsonResponse({
          kind: 'full',
          original: lines.join('\n'),
          modified: lines.map((line) => (line === 'line 15' ? 'edited' : line)).join('\n'),
        })
      : jsonResponse([
          { id: 'wt0', label: 'BE', files: [{ path: 'notes.txt', status: 'M' }], error: null },
        ]),
  )
  const { unmount } = renderWithQuery(<ChangesView tabId="MDP-8" />)
  expect(await screen.findByText('line 1')).toBeInTheDocument()
  await choose('Show only the changed parts')
  expect(screen.queryByText('line 1')).toBeNull()
  expect(screen.getByText('edited')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Show 11 unchanged lines' }))
  expect(screen.getByText('line 1')).toBeInTheDocument()
  expect(screen.queryByText('line 30')).toBeNull()
  unmount()

  renderWithQuery(<ChangesView tabId="MDP-8" />)
  expect(await screen.findByText('edited')).toBeInTheDocument()
  expect(screen.queryByText('line 1')).toBeNull()
  localStorage.removeItem('workmate.diff.changesOnly')
})

it('the menu hides the file list, and a button with its name brings it back', async () => {
  stubMatchMedia(false)
  stubFetch(() => jsonResponse([]))
  renderWithQuery(<ChangesView tabId="MDP-9" />)
  expect(screen.queryByRole('button', { name: 'Show the file list' })).toBeNull()
  await choose('Hide the file list')
  const show = await screen.findByRole('button', { name: 'Show the file list' })
  fireEvent.pointerMove(document.body, { pointerType: 'mouse' })
  fireEvent.pointerEnter(show.parentElement ?? show, { pointerType: 'mouse' })
  expect(await screen.findByRole('tooltip')).toHaveTextContent('Show the file list')
  fireEvent.click(show)
  expect(screen.queryByRole('button', { name: 'Show the file list' })).toBeNull()
  vi.unstubAllGlobals()
})

it('steps through the changed files, opens each at its first change, and is where it was left', async () => {
  const jumped = vi.fn()
  Element.prototype.scrollIntoView = jumped // jsdom has none
  stubFetch((url) =>
    url.startsWith('/api/workspace/tabs/MDP-5/changes/diff')
      ? jsonResponse({ kind: 'full', original: 'one\ntwo', modified: 'one\nthree' })
      : jsonResponse([
          {
            id: 'wt0',
            label: 'BE',
            files: [
              { path: 'src/a.ts', status: 'M' },
              { path: 'src/b.ts', status: 'M' },
            ],
            error: null,
          },
        ]),
  )
  const { unmount } = renderWithQuery(<ChangesView tabId="MDP-5" />)
  expect(await screen.findByText('1/2')).toBeInTheDocument()
  await waitFor(() => {
    expect(jumped).toHaveBeenCalledTimes(1)
  })
  expect(screen.getByRole('button', { name: /^Previous file/ })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: /^Next file/ }))
  expect(screen.getByText('2/2')).toBeInTheDocument()
  unmount()

  renderWithQuery(<ChangesView tabId="MDP-5" />)
  expect(await screen.findByText('2/2')).toBeInTheDocument()
})

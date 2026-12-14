import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ChatMarkdown } from '../workspace/ChatRows.js'
import { CopyButton } from './CopyButton.js'
import { CopyPath } from './CopyPath.js'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function stubClipboard(writeText: (text: string) => Promise<void>) {
  const mock = vi.fn(writeText)
  vi.stubGlobal('navigator', { clipboard: { writeText: mock } })
  return mock
}

it('a code block in markdown has a copy button that copies its code', async () => {
  const writeText = stubClipboard(() => Promise.resolve())
  render(<ChatMarkdown text={'Run:\n\n```sh\nnpm test\nnpm run build\n```\n'} />)
  fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
  expect(writeText).toHaveBeenCalledWith('npm test\nnpm run build')
  expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
})

it('a quoted block has a copy button too', () => {
  const writeText = stubClipboard(() => Promise.resolve())
  render(<ChatMarkdown text={'> a quoted note'} />)
  fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
  expect(writeText).toHaveBeenCalledWith('a quoted note')
})

it('the button says so when the clipboard refuses', async () => {
  stubClipboard(() => Promise.reject(new Error('denied')))
  render(<CopyButton text="x" />)
  fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Could not copy' })).toBeInTheDocument()
  })
})

it('the open file path is a button that copies the path', async () => {
  const writeText = stubClipboard(() => Promise.resolve())
  render(<CopyPath text="docs/plan.md" />)
  fireEvent.click(screen.getByRole('button', { name: 'docs/plan.md' }))
  expect(writeText).toHaveBeenCalledWith('docs/plan.md')
  expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
})

it('a quoted numbered list is copied with its numbers', () => {
  const writeText = stubClipboard(() => Promise.resolve())
  render(<ChatMarkdown text={'> 1. first\n> 2. second\n>    - nested\n> 3. third'} />)
  fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
  expect(writeText).toHaveBeenCalledWith('1. first\n2. second\n  - nested\n3. third')
})

it('a long block keeps its copy button in view while it scrolls: the button sticks to the top', () => {
  render(<ChatMarkdown text={'```\nline\n```'} />)
  const button = screen.getByRole('button', { name: 'Copy' })
  expect(button.closest('.sticky')).not.toBeNull()
})

it('a code block opens full size in a dialog, for a long line the pane cuts', async () => {
  render(
    <ChatMarkdown text={'```ts\nconst sorted = units.sort((a, b) => a.seqNo - b.seqNo)\n```\n'} />,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Show full size' }))
  const dialog = await screen.findByRole('dialog')
  expect(dialog).toHaveTextContent('const sorted = units.sort((a, b) => a.seqNo - b.seqNo)')
})

it('a quoted block has no full-size button: it wraps', () => {
  render(<ChatMarkdown text={'> a quoted note'} />)
  expect(screen.queryByRole('button', { name: 'Show full size' })).not.toBeInTheDocument()
})

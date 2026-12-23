import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useRef } from 'react'
import { expect, it, vi } from 'vitest'
import { SelectionQuote } from './SelectionQuote.js'

function Chat({ onQuote }: { readonly onQuote: (text: string) => void }): React.JSX.Element {
  const list = useRef<HTMLDivElement>(null)
  return (
    <>
      <div ref={list}>
        <p>Claude answered here</p>
      </div>
      <SelectionQuote list={list} onQuote={onQuote} onNote={vi.fn()} />
    </>
  )
}

function select(text: string): void {
  const node = screen.getByText(text).firstChild
  if (node === null) {
    throw new Error('no text node')
  }
  const range = document.createRange()
  range.setStart(node, 0)
  range.setEnd(node, 6)
  const selection = window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
  document.dispatchEvent(new Event('selectionchange'))
}

it('a selection in the chat offers Quote and Copy; Copy puts the text on the clipboard', async () => {
  const writeText = vi.fn(() => Promise.resolve())
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  const onQuote = vi.fn()
  render(<Chat onQuote={onQuote} />)
  select('Claude answered here')
  fireEvent.click(await screen.findByRole('button', { name: 'Copy' }))
  expect(writeText).toHaveBeenCalledWith('Claude')
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument()
  })
  fireEvent.click(screen.getByRole('button', { name: 'Quote' }))
  expect(onQuote).toHaveBeenCalledWith('Claude')
})

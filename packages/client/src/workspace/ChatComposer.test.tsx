import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { jsonResponse, renderWithQuery, stubFetch } from '../testSupport.js'
import { ChatComposer } from './ChatComposer.js'
import { chatDrafts } from './chatDrafts.js'

afterEach(() => {
  vi.unstubAllGlobals()
  chatDrafts.forget('one')
  chatDrafts.forget('two')
})

// A post that hangs until fail() cuts it off.
function pendingPost(): { readonly promise: Promise<Response>; readonly fail: () => void } {
  let cut: (reason: Error) => void = () => undefined
  const promise = new Promise<Response>((_resolve, reject) => {
    cut = reject
  })
  return {
    promise,
    fail: () => {
      cut(new Error('offline'))
    },
  }
}

function open(
  session: string,
  history: readonly string[] = [],
  sent: Promise<Response> | null = null, // what a post waits for
): HTMLElement {
  stubFetch(() => jsonResponse({ ok: true }))
  if (sent !== null) {
    vi.stubGlobal('fetch', () => sent)
  }
  renderWithQuery(
    <ChatComposer
      session={session}
      tabId="t"
      commands={[]}
      working={false}
      history={history}
      onAside={vi.fn()}
    />,
  )
  return screen.getByRole('textbox', { name: 'Message to Claude' })
}

it('a half-written prompt is back after the view was left, for its own session only', () => {
  fireEvent.change(open('one'), { target: { value: 'fix the\nreport' } })
  cleanup()
  expect(open('two')).toHaveValue('')
  cleanup()
  expect(open('one')).toHaveValue('fix the\nreport')
  expect(localStorage.getItem('workmate.chatDraft.one')).toBe('"fix the\\nreport"')
})

it('a pasted image is back with the prompt', async () => {
  const image = new File(['x'], 'a.png', { type: 'image/png' })
  fireEvent.paste(open('one'), { clipboardData: { files: [image] } })
  await screen.findByRole('img', { name: 'Pasted image' })
  cleanup()
  open('one')
  expect(screen.getByRole('img', { name: 'Pasted image' })).toBeInTheDocument()
})

it('a sent prompt does not come back', async () => {
  const box = open('one')
  fireEvent.change(box, { target: { value: 'go on' } })
  fireEvent.keyDown(box, { key: 'Enter' })
  await waitFor(() => {
    expect(box).toHaveValue('')
  })
  cleanup()
  expect(open('one')).toHaveValue('')
  expect(localStorage.getItem('workmate.chatDraft.one')).toBeNull()
})

it('looking at an earlier prompt keeps the typed one as the draft', () => {
  const box = open('one', ['earlier'])
  fireEvent.change(box, { target: { value: 'typed' } })
  fireEvent.keyDown(box, { key: 'ArrowUp' })
  expect(box).toHaveValue('earlier')
  cleanup()
  expect(open('one')).toHaveValue('typed')
})

it('a prompt that could not be sent is back in the box, before what was typed since', async () => {
  const post = pendingPost()
  const box = open('one', [], post.promise)
  fireEvent.change(box, { target: { value: 'first' } })
  fireEvent.keyDown(box, { key: 'Enter' })
  expect(box).toHaveValue('')
  fireEvent.change(box, { target: { value: 'second' } })
  post.fail()
  await waitFor(() => {
    expect(box).toHaveValue('first\n\nsecond')
  })
  expect(screen.getByRole('alert')).toBeInTheDocument()
})

it('a prompt that fails after the view was left waits there as the draft', async () => {
  const post = pendingPost()
  const box = open('one', [], post.promise)
  fireEvent.change(box, { target: { value: 'first' } })
  fireEvent.keyDown(box, { key: 'Enter' })
  cleanup()
  post.fail()
  await waitFor(() => {
    expect(chatDrafts.read('one')?.text).toBe('first')
  })
  expect(open('one')).toHaveValue('first')
})

it('images come in through the file button or a drop; any other dropped file is refused, not opened', async () => {
  const box = open('one')
  const image = new File(['x'], 'a.png', { type: 'image/png' })
  fireEvent.change(screen.getByLabelText('Choose images'), { target: { files: [image] } })
  expect(await screen.findAllByRole('img', { name: 'Pasted image' })).toHaveLength(1)
  fireEvent.drop(box, { dataTransfer: { files: [image], types: ['Files'] } })
  await waitFor(() => {
    expect(screen.getAllByRole('img', { name: 'Pasted image' })).toHaveLength(2)
  })
  const text = new File(['x'], 'a.txt', { type: 'text/plain' })
  // false: the default (the browser opening the file) was prevented
  expect(fireEvent.drop(box, { dataTransfer: { files: [text], types: ['Files'] } })).toBe(false)
  expect(screen.getByRole('alert')).toHaveTextContent('Only images')
})

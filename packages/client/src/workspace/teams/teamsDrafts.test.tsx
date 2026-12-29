import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { TeamsPerson } from '@workmate/core'
import { afterEach, expect, it, vi } from 'vitest'
import { TeamsComposer, type TeamsComposerProps } from './TeamsComposer.js'
import { insertImage, restoreImages, setEditorHtml, editorHtml } from './teamsComposerDom.js'
import { teamsDrafts } from './teamsDrafts.js'

const KEY = 'MDP-1:c1:reply'
const PEOPLE: readonly TeamsPerson[] = [{ mri: '8:orgid:1', displayName: 'Minh Tran' }]
const PICTURE = {
  id: 3,
  dataUrl: 'data:image/png;base64,eA==',
  data: 'eA==',
  contentType: 'image/png',
  fileName: 'a.png',
  width: 1,
  height: 1,
}

afterEach(() => {
  teamsDrafts.forget(KEY)
})

function open(overrides: Partial<TeamsComposerProps> = {}): HTMLElement {
  render(
    <TeamsComposer
      mode="reply"
      people={PEOPLE}
      label="Reply"
      submitLabel="Send"
      draftKey={KEY}
      onSend={() => Promise.resolve({ ok: true })}
      {...overrides}
    />,
  )
  return screen.getByRole('textbox', { name: 'Reply' })
}

function type(editor: HTMLElement, text: string): void {
  editor.textContent = text
  window.getSelection()?.collapse(editor.firstChild, text.length)
  fireEvent.input(editor)
}

it('a half-written reply is back with a tag that still sends as a tag', async () => {
  type(open(), 'hi @min')
  fireEvent.mouseDown(screen.getByRole('option', { name: 'Minh Tran' }))
  cleanup()
  const onSend = vi.fn<TeamsComposerProps['onSend']>().mockResolvedValue({ ok: true })
  expect(open({ onSend }).textContent).toContain('hi @Minh Tran')
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await waitFor(() => {
    expect(onSend.mock.calls[0]?.[0].mentions).toEqual([
      { text: '@Minh Tran', mri: '8:orgid:1', displayName: 'Minh Tran' },
    ])
  })
})

it('a sent reply is gone, a failed one stays', async () => {
  type(open({ onSend: () => Promise.resolve({ ok: false, message: 'no', uncertain: false }) }), 'x')
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await screen.findByText('no')
  cleanup()
  const editor = open()
  expect(editor.textContent).toBe('x')
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await waitFor(() => {
    expect(editor.innerHTML).toBe('')
  })
  cleanup()
  expect(open().textContent).toBe('')
})

it('text nobody touched is not kept, so a newer prepared text shows', () => {
  open({ initialHtml: '<p>old</p>' })
  cleanup()
  expect(open({ initialHtml: '<p>new</p>' }).textContent).toBe('new')
})

it('an edited subject is back with the text', () => {
  open({ mode: 'post', withSubject: true, initialSubject: 'S', initialHtml: '<p>body</p>' })
  fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'S2' } })
  cleanup()
  expect(open({ mode: 'post', withSubject: true, initialSubject: 'S' }).textContent).toBe('body')
  expect(screen.getByLabelText('Subject')).toHaveValue('S2')
})

it('an attached file is back, and stays away once removed', async () => {
  open()
  const file = new File(['abc'], 'log.txt', { type: 'text/plain' })
  fireEvent.change(screen.getByLabelText('Choose files'), { target: { files: [file] } })
  await screen.findByText('log.txt')
  cleanup()
  open()
  fireEvent.click(screen.getByRole('button', { name: 'Remove log.txt' }))
  cleanup()
  open()
  expect(screen.queryByText('log.txt')).not.toBeInTheDocument()
})

it('a picture is kept without its data in the text, and put back in its place', () => {
  const editor = document.createElement('div')
  editor.append('see ')
  insertImage(editor, PICTURE)
  const html = editorHtml(editor)
  expect(html).not.toContain('base64')
  setEditorHtml(editor, html)
  restoreImages(editor, [PICTURE])
  expect(editor.querySelector('img')?.getAttribute('src')).toBe(PICTURE.dataUrl)
  // After a restart the picture is gone: its place goes too.
  setEditorHtml(editor, html)
  restoreImages(editor, [])
  expect(editor.innerHTML).toBe('see ')
})

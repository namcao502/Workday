import { fireEvent, screen, waitFor } from '@testing-library/react'
import type { TeamsReadView } from '@workmate/core'
import { afterEach, expect, it, vi } from 'vitest'
import { jsonResponse, renderWithQuery, stubFetch } from '../../testSupport.js'
import { TeamsPostCard } from './TeamsPostCard.js'
import { teamsDrafts } from './teamsDrafts.js'
import { outcomeOf, type SendAction } from './teamsSend.js'

type NotPosted = Extract<TeamsReadView, { state: 'notPosted' }>

function view(posted: boolean): NotPosted {
  return {
    state: 'notPosted',
    options: [],
    channelId: 'ch1',
    draft: {
      subject: 'MDP-1 Title',
      body: 'text',
      bodyHtml: '<p>text<script>x</script></p>',
      lead: null,
    },
    posted,
    people: [],
    pending: [],
    bugReplies: [],
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  teamsDrafts.forget('MDP-1:ch1:post')
})

it('post card warns first when the ticket was posted', async () => {
  const fetchMock = stubFetch(() => jsonResponse({ ok: true, id: 'p1' }))
  const send: SendAction = async (action) => outcomeOf(await action())
  renderWithQuery(
    <TeamsPostCard ticket="MDP-1" view={view(true)} label="New post" locked={false} send={send} />,
  )
  expect(screen.getByLabelText('Subject')).toHaveValue('MDP-1 Title')
  const editor = screen.getByRole('textbox', { name: 'New post' })
  await waitFor(() => {
    expect(editor.textContent).toBe('text')
  })
  fireEvent.click(screen.getByRole('button', { name: 'Post' }))
  expect(await screen.findByText(/already posted/)).toBeInTheDocument()
  expect(fetchMock.mock.calls.some(([url]) => url === '/api/teams/MDP-1/post')).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'Post' }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/teams/MDP-1/post',
      expect.objectContaining({ method: 'POST' }),
    )
  })
})

it('keeps every button in one row below the editor: format, Post and Reload draft', () => {
  const send: SendAction = async (action) => outcomeOf(await action())
  renderWithQuery(
    <TeamsPostCard ticket="MDP-1" view={view(false)} label="New post" locked={false} send={send} />,
  )
  const row = screen.getByRole('button', { name: 'Post' }).parentElement
  const editor = screen.getByRole('textbox', { name: 'New post' })

  expect(screen.getByRole('button', { name: 'Reload draft' }).parentElement).toBe(row)
  expect(row?.contains(screen.getByRole('button', { name: /bold/i }))).toBe(true)
  // The row follows the editor, so nothing sits between the subject and the text.
  expect(editor.compareDocumentPosition(row as Node) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0)
})

it('reloads the draft of the shown channel', async () => {
  const fetchMock = stubFetch(() =>
    jsonResponse({ subject: 'MDP-1: Add a column', body: '', bodyHtml: '', lead: null }),
  )
  const send: SendAction = async (action) => outcomeOf(await action())
  renderWithQuery(
    <TeamsPostCard ticket="MDP-1" view={view(false)} label="New post" locked={false} send={send} />,
  )

  fireEvent.click(screen.getByRole('button', { name: 'Reload draft' }))

  await waitFor(() => {
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/teams/MDP-1/draft?channel=ch1')).toBe(
      true,
    )
  })
})

it('the post editor grows into the free height instead of a fixed box', () => {
  const send: SendAction = async (action) => outcomeOf(await action())
  renderWithQuery(
    <TeamsPostCard ticket="MDP-1" view={view(false)} label="New post" locked={false} send={send} />,
  )
  const editor = screen.getByRole('textbox', { name: 'New post' })
  expect(editor).toHaveClass('flex-1')
  expect(editor).not.toHaveClass('max-h-60')
})

it('a test screenshot from docs/<ticket>/test is picked and lands above the PR lines', async () => {
  class LoadedImage {
    onload: (() => void) | null = null
    naturalWidth = 640
    naturalHeight = 480
    set src(_value: string) {
      queueMicrotask(() => this.onload?.())
    }
  }
  vi.stubGlobal('Image', LoadedImage)
  const fetchMock = stubFetch((url) => {
    if (url === '/api/workspace/tabs/MDP-1/files') {
      const paths = ['plan.md', 'test/grid.png', 'test/run.ts', 'test/empty.jpg']
      return jsonResponse([{ id: 'docs', label: 'docs/MDP-1', root: 'C:/d', paths, error: null }])
    }
    if (url.startsWith('/api/workspace/tabs/MDP-1/files/raw')) {
      return new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), {
        headers: { 'content-type': 'image/png' },
      })
    }
    return jsonResponse({ ok: true })
  })
  const send: SendAction = async (action) => outcomeOf(await action())
  const withPrs: NotPosted = {
    ...view(false),
    draft: { ...view(false).draft, bodyHtml: '<p>Intro</p><p>[BE]<br>main: u</p>' },
  }
  renderWithQuery(
    <TeamsPostCard ticket="MDP-1" view={withPrs} label="New post" locked={false} send={send} />,
  )
  const editor = screen.getByRole('textbox', { name: 'New post' })
  fireEvent.click(await screen.findByRole('button', { name: 'Test images' }))
  // Only the images of the test folder are offered.
  expect(screen.queryByRole('checkbox', { name: 'run.ts' })).toBeNull()
  fireEvent.click(screen.getByRole('checkbox', { name: 'grid.png' }))
  fireEvent.click(screen.getByRole('button', { name: 'Insert' }))
  await waitFor(() => {
    expect(editor.querySelector('img[data-local-image]')).not.toBeNull()
  })
  expect(fetchMock.mock.calls.map(([url]) => url)).toContain(
    '/api/workspace/tabs/MDP-1/files/raw?group=docs&path=test%2Fgrid.png',
  )
  const blocks = [...editor.children].map((block) =>
    block.querySelector('img') === null ? block.textContent : 'IMAGE',
  )
  expect(blocks).toEqual(['Intro', 'IMAGE', '[BE]main: u'])
  // The inserted picture opens large on click, as a picture in the thread does.
  fireEvent.click(editor.querySelector('img[data-local-image]') as HTMLElement)
  expect(screen.getByRole('dialog', { name: 'Image viewer' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  // So does a test screenshot in the picker, without ticking it.
  fireEvent.click(screen.getByRole('button', { name: 'Test images' }))
  fireEvent.click(screen.getByRole('button', { name: 'Preview grid.png' }))
  expect(screen.getByRole('dialog', { name: 'Image viewer' })).toBeInTheDocument()
})

it('a test screenshot goes where the caret was, and the picker stays open while one is viewed large', async () => {
  class LoadedImage {
    onload: (() => void) | null = null
    naturalWidth = 640
    naturalHeight = 480
    set src(_value: string) {
      queueMicrotask(() => this.onload?.())
    }
  }
  vi.stubGlobal('Image', LoadedImage)
  stubFetch((url) => {
    if (url === '/api/workspace/tabs/MDP-1/files') {
      const paths = ['test/grid.png']
      return jsonResponse([{ id: 'docs', label: 'docs/MDP-1', root: 'C:/d', paths, error: null }])
    }
    if (url.startsWith('/api/workspace/tabs/MDP-1/files/raw')) {
      return new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), {
        headers: { 'content-type': 'image/png' },
      })
    }
    return jsonResponse({ ok: true })
  })
  const send: SendAction = async (action) => outcomeOf(await action())
  const withPrs: NotPosted = {
    ...view(false),
    draft: { ...view(false).draft, bodyHtml: '<p>Intro</p><p>Outro</p><p>[BE]<br>main: u</p>' },
  }
  renderWithQuery(
    <TeamsPostCard ticket="MDP-1" view={withPrs} label="New post" locked={false} send={send} />,
  )
  const editor = screen.getByRole('textbox', { name: 'New post' })
  await waitFor(() => {
    expect(editor.textContent).toContain('Intro')
  })
  // The caret at the end of "Intro", then the picker takes the focus.
  window.getSelection()?.collapse(editor.querySelector('p')?.firstChild ?? editor, 5)
  fireEvent.click(await screen.findByRole('button', { name: 'Test images' }))
  fireEvent.click(screen.getByRole('button', { name: 'Preview grid.png' }))
  expect(screen.getByRole('dialog', { name: 'Image viewer' })).toBeInTheDocument()
  fireEvent.pointerDown(screen.getByRole('dialog', { name: 'Image viewer' }))
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  fireEvent.click(screen.getByRole('checkbox', { name: 'grid.png' }))
  fireEvent.click(screen.getByRole('button', { name: 'Insert' }))
  await waitFor(() => {
    expect(editor.querySelector('img[data-local-image]')).not.toBeNull()
  })
  const blocks = [...editor.children].map((block) =>
    block.querySelector('img') === null ? block.textContent : `${block.textContent}+IMAGE`,
  )
  expect(blocks).toEqual(['Intro+IMAGE', 'Outro', '[BE]main: u'])
})

it('Reload draft drops the kept text for the fresh draft', async () => {
  stubFetch(() =>
    jsonResponse({ subject: 'MDP-1 Title', body: '', bodyHtml: '<p>fresh</p>', lead: null }),
  )
  const send: SendAction = async (action) => outcomeOf(await action())
  renderWithQuery(
    <TeamsPostCard ticket="MDP-1" view={view(false)} label="New post" locked={false} send={send} />,
  )
  const editor = screen.getByRole('textbox', { name: 'New post' })
  editor.textContent = 'mine'
  fireEvent.input(editor)
  expect(teamsDrafts.read('MDP-1:ch1:post')?.html).toBe('mine')

  fireEvent.click(screen.getByRole('button', { name: 'Reload draft' }))

  await waitFor(() => {
    expect(screen.getByRole('textbox', { name: 'New post' }).textContent).toBe('text')
  })
  expect(teamsDrafts.read('MDP-1:ch1:post')).toBeNull()
})

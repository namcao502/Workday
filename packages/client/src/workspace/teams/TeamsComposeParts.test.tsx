import { screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { jsonResponse, renderWithQuery, stubFetch } from '../../testSupport.js'
import type { TeamsMessage } from '@workmate/core'
import { TeamsEditBox, TeamsReplyBox } from './TeamsComposeParts.js'
import { outcomeOf, type SendAction } from './teamsSend.js'

afterEach(() => {
  vi.unstubAllGlobals()
})

function stubTestImages(): void {
  stubFetch((url) => {
    if (url === '/api/workspace/tabs/MDP-1/files') {
      const paths = ['plan.md', 'test/grid.png']
      return jsonResponse([{ id: 'docs', label: 'docs/MDP-1', root: 'C:/d', paths, error: null }])
    }
    return jsonResponse({ ok: true })
  })
}

it('a reply offers the test screenshots too, not only the first post', async () => {
  stubTestImages()
  const send: SendAction = async (action) => outcomeOf(await action())
  renderWithQuery(
    <TeamsReplyBox
      ticket="MDP-1"
      conversationId="c1"
      rootId="r1"
      people={[]}
      label="Reply"
      locked={false}
      send={send}
    />,
  )
  expect(await screen.findByRole('button', { name: 'Test images' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Add an image' })).toBeInTheDocument()
})

it('editing a message offers the test screenshots and images, but no attached file', async () => {
  stubTestImages()
  const send: SendAction = async (action) => outcomeOf(await action())
  const message: TeamsMessage = {
    id: 'm1',
    senderId: 'me',
    senderName: 'Me',
    sentAt: '2026-12-09T08:00:00Z',
    editedAt: null,
    subject: null,
    content: '<p>hello</p>',
    isPlainText: false,
    mentionMris: {},
    hasFiles: false,
    reactions: [],
    rootMessageId: null,
    files: [],
  }
  renderWithQuery(
    <TeamsEditBox
      ticket="MDP-1"
      conversationId="c1"
      message={message}
      isRoot={false}
      people={[]}
      locked={false}
      send={send}
      onClose={vi.fn()}
    />,
  )
  expect(await screen.findByRole('button', { name: 'Test images' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Add an image' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Attach a file' })).not.toBeInTheDocument()
})

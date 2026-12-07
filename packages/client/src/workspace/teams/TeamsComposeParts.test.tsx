import { screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { jsonResponse, renderWithQuery, stubFetch } from '../../testSupport.js'
import { TeamsReplyBox } from './TeamsComposeParts.js'
import { outcomeOf, type SendAction } from './teamsSend.js'

afterEach(() => {
  vi.unstubAllGlobals()
})

it('a reply offers the test screenshots too, not only the first post', async () => {
  stubFetch((url) => {
    if (url === '/api/workspace/tabs/MDP-1/files') {
      const paths = ['plan.md', 'test/grid.png']
      return jsonResponse([{ id: 'docs', label: 'docs/MDP-1', root: 'C:/d', paths, error: null }])
    }
    return jsonResponse({ ok: true })
  })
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

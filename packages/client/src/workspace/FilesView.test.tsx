import { screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { jsonResponse, renderWithQuery, stubFetch } from '../testSupport.js'
import { FilesView } from './FilesView.js'

it('a tab with no worktree or docs folder says so instead of a blank pane', async () => {
  stubFetch(() => jsonResponse([]))
  renderWithQuery(<FilesView tabId="MDP-1" />)
  expect(await screen.findByText('This tab has no worktree or docs folder yet')).toBeInTheDocument()
})

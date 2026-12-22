import { fireEvent, render, screen } from '@testing-library/react'
import type { WorkspaceTab } from '@workday/core'
import { afterEach, expect, it, vi } from 'vitest'
import { stubMatchMedia } from '../testSupport.js'
import { WorkspaceTabs } from './WorkspaceTabs.js'

afterEach(() => {
  vi.unstubAllGlobals()
})

const ticket = (id: string): WorkspaceTab => ({ id, kind: 'ticket', folder: null, sessions: [id] })

function renderPhone(onSelect = vi.fn(), onClose = vi.fn()) {
  stubMatchMedia(true)
  render(
    <WorkspaceTabs
      tabs={['MDP-1', 'MDP-2', 'MDP-3'].map(ticket)}
      sessions={[{ name: 'MDP-3', running: true, working: false, wait: 'finished' }]}
      selectedId="MDP-1"
      recentFolders={[]}
      onSelect={onSelect}
      onClose={onClose}
      onAddTerminal={() => undefined}
      onForgetFolder={() => undefined}
      onMove={() => undefined}
    />,
  )
  return { onSelect, onClose }
}

it('a phone picks a tab from one list, which also closes the picked one', () => {
  const { onSelect, onClose } = renderPhone()

  expect(screen.queryByRole('group', { name: 'Workspace tabs' })).toBeNull()
  const picker = screen.getByRole('button', { name: /Workspace tabs: MDP-1/ })
  expect(picker).toHaveAttribute('data-waiting', 'true') // another tab has a session waiting

  fireEvent.click(picker)
  fireEvent.click(screen.getByRole('menuitem', { name: /MDP-3/ }))
  expect(onSelect).toHaveBeenCalledWith('MDP-3')

  fireEvent.click(picker)
  fireEvent.click(screen.getByRole('menuitem', { name: 'Close MDP-1' }))
  expect(onClose).toHaveBeenCalledWith(expect.objectContaining({ id: 'MDP-1' }))
})

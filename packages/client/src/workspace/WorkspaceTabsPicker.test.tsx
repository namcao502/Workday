import { fireEvent, render, screen } from '@testing-library/react'
import type { WorkspaceTab } from '@workmate/core'
import { afterEach, expect, it, vi } from 'vitest'
import { stubMatchMedia } from '../testSupport.js'
import { QueryClient } from '@tanstack/react-query'
import { menuTargetOf } from '../ui/contextMenu.js'
import { runMenuItem } from '../ui/contextMenuActions.js'
import { WorkspaceTabs } from './WorkspaceTabs.js'

afterEach(() => {
  vi.unstubAllGlobals()
})

const ticket = (id: string): WorkspaceTab => ({ id, kind: 'ticket', folder: null, sessions: [id] })

function renderPhone(onSelect = vi.fn(), onClose = vi.fn()) {
  render(
    <WorkspaceTabs
      named
      summaries={{}}
      tabs={['MDP-1', 'MDP-2', 'MDP-3'].map(ticket)}
      sessions={[
        {
          name: 'MDP-3',
          running: true,
          working: false,
          wait: 'finished',
          title: null,
          named: false,
        },
      ]}
      selectedId="MDP-1"
      recentFolders={[]}
      tickets={[]}
      onOpenTicket={() => undefined}
      onSelect={onSelect}
      onClose={onClose}
      onCloseOthers={vi.fn()}
      onAddTerminal={() => undefined}
      onForgetFolder={() => undefined}
    />,
  )
  return { onSelect, onClose }
}

it('a phone picks a tab from one list, which also closes the picked one', () => {
  const { onSelect, onClose } = renderPhone()

  const picker = screen.getByRole('button', { name: /Workspace tabs: MDP-1/ })
  expect(picker).toHaveTextContent('MDP-1')
  expect(picker.querySelector('[data-mark="finished"]')).not.toBeNull() // another tab has a session waiting

  fireEvent.click(picker)
  fireEvent.click(screen.getByRole('menuitem', { name: /MDP-3/ }))
  expect(onSelect).toHaveBeenCalledWith('MDP-3')

  fireEvent.click(picker)
  fireEvent.click(screen.getByRole('menuitem', { name: 'Close MDP-1' }))
  expect(onClose).toHaveBeenCalledWith(expect.objectContaining({ id: 'MDP-1' }))
})

it('closes the open tab or every other one from the right-click menu of the button', async () => {
  stubMatchMedia(false)
  const onClose = vi.fn()
  const onCloseOthers = vi.fn()
  render(
    <WorkspaceTabs
      named={false}
      summaries={{}}
      tabs={['MDP-1', 'MDP-2'].map(ticket)}
      sessions={[]}
      selectedId="MDP-1"
      recentFolders={[]}
      tickets={[]}
      onOpenTicket={() => undefined}
      onSelect={() => undefined}
      onClose={onClose}
      onCloseOthers={onCloseOthers}
      onAddTerminal={() => undefined}
      onForgetFolder={() => undefined}
    />,
  )
  const target = menuTargetOf(screen.getByRole('button', { name: 'Workspace tabs: MDP-1' }))
  expect(target.ticket?.key).toBe('MDP-1')

  await runMenuItem('closeTab', target, new QueryClient())
  await runMenuItem('closeOtherTabs', target, new QueryClient())

  expect(onClose).toHaveBeenCalledWith(expect.objectContaining({ id: 'MDP-1' }))
  expect(onCloseOthers).toHaveBeenCalledWith(expect.objectContaining({ id: 'MDP-1' }))
})

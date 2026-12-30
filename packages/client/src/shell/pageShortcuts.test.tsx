import { renderHook } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import type { WorkspaceView } from '@workmate/core'
import { nextWaitingSession, pageForShortcut, usePageShortcuts } from './pageShortcuts.js'

afterEach(() => {
  window.location.hash = ''
})

function key(code: string, init: KeyboardEventInit = {}): KeyboardEvent {
  return new KeyboardEvent('keydown', { code, altKey: true, ...init })
}

it('Alt+1 to Alt+4 name the pages in sidebar order', () => {
  expect(pageForShortcut(key('Digit1'))).toBe('tickets')
  expect(pageForShortcut(key('Digit2'))).toBe('workspace')
  expect(pageForShortcut(key('Digit4'))).toBe('settings')
})

it('other keys, the numpad (Alt codes) and extra modifiers are not page shortcuts', () => {
  expect(pageForShortcut(key('Digit5'))).toBeNull()
  expect(pageForShortcut(key('Numpad1'))).toBeNull()
  expect(pageForShortcut(key('Digit1', { altKey: false }))).toBeNull()
  expect(pageForShortcut(key('Digit1', { ctrlKey: true }))).toBeNull()
  expect(pageForShortcut(key('Digit1', { shiftKey: true }))).toBeNull()
})

it('the hook switches the page on Alt+3', () => {
  renderHook(() => {
    usePageShortcuts(undefined)
  })
  window.dispatchEvent(key('Digit3'))
  expect(window.location.hash).toBe('#/timesheet')
})

const WORKSPACE: WorkspaceView = {
  configured: true,
  tabs: [
    { id: 'MDP-1', kind: 'ticket', folder: null, sessions: ['MDP-1'] },
    { id: 'MDP-2', kind: 'ticket', folder: null, sessions: ['MDP-2', 'MDP-2~2'] },
  ],
  sessions: [
    { name: 'MDP-1', running: true, wait: 'permission', working: false, title: null, named: false },
    { name: 'MDP-2', running: true, wait: null, working: true, title: null, named: false },
    { name: 'MDP-2~2', running: true, wait: 'question', working: false, title: null, named: false },
  ],
  starting: [],
  recentFolders: [],
}

it('Alt+W goes to the next session waiting on the user, after the open one, wrapping around', () => {
  expect(nextWaitingSession(WORKSPACE, '#/tickets')).toEqual({ tab: 'MDP-1', session: 'MDP-1' })
  expect(nextWaitingSession(WORKSPACE, '#/workspace/MDP-1/MDP-1')).toEqual({
    tab: 'MDP-2',
    session: 'MDP-2~2',
  })
  expect(nextWaitingSession(WORKSPACE, '#/workspace/MDP-2/MDP-2~2')).toEqual({
    tab: 'MDP-1',
    session: 'MDP-1',
  })
  const none = { ...WORKSPACE, sessions: WORKSPACE.sessions.map((s) => ({ ...s, wait: null })) }
  expect(nextWaitingSession(none, '#/tickets')).toBeNull()
})

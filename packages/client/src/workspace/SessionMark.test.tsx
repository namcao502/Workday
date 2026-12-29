import type { SessionView, WorkspaceTab } from '@workmate/core'
import { expect, it } from 'vitest'
import { markOf, markOfTab } from './SessionMark.js'

function session(name: string, overrides: Partial<SessionView> = {}): SessionView {
  return {
    name,
    running: true,
    working: false,
    wait: null,
    title: null,
    named: false,
    ...overrides,
  }
}

const tab: WorkspaceTab = {
  id: 'MDP-1',
  kind: 'ticket',
  folder: null,
  sessions: ['MDP-1', 'MDP-1~2'],
}

it('tells a question, a finished turn and work apart; a question also while working', () => {
  expect(markOf(session('a', { wait: 'permission', working: true }))).toBe('needsYou')
  expect(markOf(session('a', { wait: 'question' }))).toBe('needsYou')
  expect(markOf(session('a', { wait: 'finished' }))).toBe('finished')
  expect(markOf(session('a', { working: true }))).toBe('working')
  expect(markOf(session('a'))).toBeNull()
  expect(markOf(undefined)).toBeNull()
})

it('a tab shows what most needs the user among its own sessions', () => {
  const working = session('MDP-1', { working: true })
  expect(markOfTab(tab, [working, session('MDP-1~2', { wait: 'finished' })])).toBe('finished')
  expect(markOfTab(tab, [working, session('MDP-2', { wait: 'question' })])).toBe('working')
})

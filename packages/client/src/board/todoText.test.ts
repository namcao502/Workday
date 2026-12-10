import type { TodoItem } from '@workday/core'
import { expect, it } from 'vitest'
import { todoText } from './todoText.js'

const context = { ticketOf: () => undefined, repoLabels: {}, language: 'en' as const }

function waiting(session: string): TodoItem {
  return { kind: 'claudeWaiting', session, tab: 'MDP-1', ticketKey: 'MDP-1', wait: 'finished' }
}

it('a waiting Claude names its session when the tab has a second one', () => {
  expect(todoText(waiting('MDP-1'), context).title).toBe('Claude is done - your turn')
  expect(todoText(waiting('MDP-1~2'), context).title).toBe('Claude 2: Claude is done - your turn')
})

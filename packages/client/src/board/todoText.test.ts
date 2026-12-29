import type { Ticket, TodoItem } from '@workmate/core'
import { expect, it } from 'vitest'
import { todoText } from './todoText.js'

const context = { ticketOf: () => undefined, repoLabels: {}, language: 'en' as const }

function waiting(session: string): TodoItem {
  return {
    kind: 'claudeWaiting',
    session,
    tab: 'MDP-1',
    ticketKey: 'MDP-1',
    wait: 'finished',
    title: null,
  }
}

it('a waiting Claude names its session when the tab has a second one', () => {
  expect(todoText(waiting('MDP-1'), context).title).toBe('Claude is done - your turn')
  expect(todoText(waiting('MDP-1~2'), context).title).toBe('Claude 2: Claude is done - your turn')
})

const TICKET: Ticket = {
  key: 'MDP-1',
  summary: 'Fix the sort',
  dueDate: '2026-12-12',
  eta: null,
  devPriority: null,
  status: 'Dev Deployed',
  statusCategory: 'indeterminate',
  statusCategoryChangedAt: null,
  issueType: 'Task',
  timeSpentSeconds: null,
  updated: null,
  parentKey: null,
  linkedKeys: [],
}

const withTicket = { ...context, ticketOf: () => TICKET }

it('the detail carries the summary, unless the group header above already shows it', () => {
  const overdue: TodoItem = { kind: 'overdue', ticketKey: 'MDP-1', section: 'inProgress' }
  const ready: TodoItem = { kind: 'readyToTest', ticketKey: 'MDP-1', steps: [], deploy: null }
  expect(todoText(overdue, withTicket).detail).toBe('Fix the sort')
  expect(todoText(overdue, { ...withTicket, summaryInHeader: true }).detail).toBe('')
  expect(todoText(ready, withTicket).detail).toBe('Fix the sort - Jira: Dev Deployed')
  expect(todoText(ready, { ...withTicket, summaryInHeader: true }).detail).toBe(
    'Jira: Dev Deployed',
  )
})

it('a review wait says how long, and that the due date is close', () => {
  const item = { kind: 'prWaiting', ticketKey: 'MDP-1', days: 3, due: 'none', prs: [] } as const
  expect(todoText(item, context).title).toBe('Waiting for a review for 3 workday(s)')
  expect(todoText({ ...item, days: null, due: 'overdue' }, context)).toMatchObject({
    title: 'Waiting for a review - past its due date',
    tone: 'danger',
  })
})

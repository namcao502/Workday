import type { BoardRow, WorkspaceTab } from '@workmate/core'
import { expect, it } from 'vitest'
import { buildCommands, type CommandInput } from './commands.js'

function row(key: string, summary: string): BoardRow {
  return {
    ticket: {
      key,
      summary,
      dueDate: null,
      eta: null,
      devPriority: null,
      status: 'In Progress',
      statusCategory: null,
      statusCategoryChangedAt: null,
      issueType: null,
      timeSpentSeconds: null,
      updated: null,
      parentKey: null,
      linkedKeys: [],
    },
    section: 'inProgress',
    dueUrgency: 'none',
    etaUrgency: 'none',
    url: `https://example.atlassian.net/browse/${key}`,
  }
}

const TABS: readonly WorkspaceTab[] = [
  { id: 'MDP-1', kind: 'ticket', folder: null, sessions: ['MDP-1'] },
  { id: 'claude', kind: 'terminal', folder: 'C:\\Work\\Notes', sessions: ['claude'] },
]

function input(overrides: Partial<CommandInput> = {}): CommandInput {
  return {
    rows: [row('MDP-1', 'Fix the label'), row('MDP-8627', 'Printify order stuck')],
    tabs: TABS,
    settings: [{ id: 'jira', title: 'Jira', keywords: 'jql token', group: 'Integrations' }],
    ...overrides,
  }
}

it('lists the open tabs, the board tickets, the pages, the settings and the shortcut list', () => {
  const sections = buildCommands(input()).map((command) => command.section)
  expect([...new Set(sections)]).toEqual(['tabs', 'tickets', 'pages', 'settings', 'actions'])
})

it('a ticket with an open tab shows once, as the tab with its summary; one without opens it', () => {
  const commands = buildCommands(input())
  const tickets = commands.filter((command) => command.section === 'tickets')
  expect(tickets.map((command) => command.target)).toEqual([
    { kind: 'openTicket', key: 'MDP-8627' },
  ])
  const tab = commands.find((command) => command.id === 'tab:MDP-1')
  expect(tab?.detail).toBe('Fix the label')
  expect(tab?.textValue).toContain('Fix the label')
})

it('a ticket is found by its number or its summary', () => {
  const ticket = buildCommands(input()).find((command) => command.id === 'ticket:MDP-8627')
  expect(ticket?.textValue).toContain('8627')
  expect(ticket?.textValue).toContain('Printify order stuck')
})

it('a folder tab is named by its folder and found by its path', () => {
  const tab = buildCommands(input()).find((command) => command.id === 'tab:claude')
  expect(tab?.label).toBe('Notes')
  expect(tab?.textValue).toContain('C:\\Work\\Notes')
})

it('a setting is found by its search words and says its group', () => {
  const jira = buildCommands(input()).find((command) => command.id === 'settings:jira')
  expect(jira?.textValue).toContain('jql')
  expect(jira?.detail).toBe('Integrations')
  expect(jira?.target).toEqual({ kind: 'settings', entry: 'jira' })
})

import type { WorkspaceTab } from '@workmate/core'
import { describe, expect, it } from 'vitest'
import { claudeWaitNotice } from './claudeWaitNotice.js'

const ticketTab: WorkspaceTab = {
  id: 'MDP-1',
  kind: 'ticket',
  folder: null,
  sessions: ['MDP-1', 'MDP-1~2'],
}

const terminalTab: WorkspaceTab = {
  id: 'claude',
  kind: 'terminal',
  folder: 'C:/Project/pj-draft',
  sessions: ['claude', 'claude~3'],
}

function subjectOf(session: string, tab: WorkspaceTab): string {
  const { event } = claudeWaitNotice(session, tab, 'finished')
  return event.type === 'claudeWait' ? event.subject : ''
}

describe('claudeWaitNotice', () => {
  it('names the tab alone for its first session', () => {
    expect(subjectOf('MDP-1', ticketTab)).toBe('MDP-1')
    expect(subjectOf('claude', terminalTab)).toBe('Terminal pj-draft')
  })

  it('adds the session for a second one, so two in one folder are told apart', () => {
    expect(subjectOf('MDP-1~2', ticketTab)).toBe('MDP-1 - Claude 2')
    expect(subjectOf('claude~3', terminalTab)).toBe('Terminal pj-draft - Claude 3')
  })

  it('calls a second session by its name, as its button does', () => {
    const { event } = claudeWaitNotice('MDP-1~2', ticketTab, 'finished', null, 'Review the SQL')
    expect(event).toMatchObject({ subject: 'MDP-1 - Review the SQL' })
  })

  it('keeps one notice per session', () => {
    const first = claudeWaitNotice('MDP-1', ticketTab, 'finished')
    const second = claudeWaitNotice('MDP-1~2', ticketTab, 'finished')
    expect(first.place).not.toBe(second.place)
  })
})

import type { BoardRow, WorkspaceTab } from '@workmate/core'
import { t } from '../i18n.js'
import type { SettingsEntryId } from '../settings/settingsNav.js'
import { tabLabel } from '../workspace/WorkspaceTabs.js'
import { pageLabel, PAGE_IDS, type PageId } from './pages.js'

export type CommandSection = 'tabs' | 'tickets' | 'pages' | 'settings' | 'actions'

export type CommandTarget =
  | { readonly kind: 'page'; readonly page: PageId }
  | { readonly kind: 'tab'; readonly tab: string }
  | { readonly kind: 'openTicket'; readonly key: string }
  | { readonly kind: 'settings'; readonly entry: SettingsEntryId }
  | { readonly kind: 'shortcuts' }

export interface Command {
  readonly id: string
  readonly section: CommandSection
  readonly label: string
  readonly detail: string | null // a second, muted line: the ticket summary, the settings group
  readonly textValue: string // what the search matches
  readonly target: CommandTarget
}

export interface SettingsCommandSource {
  readonly id: SettingsEntryId
  readonly title: string
  readonly keywords: string
  readonly group: string
}

export interface CommandInput {
  readonly rows: readonly BoardRow[]
  readonly tabs: readonly WorkspaceTab[]
  readonly settings: readonly SettingsCommandSource[]
}

// Everything Ctrl+K can reach, in the order the sections show.
export function buildCommands(input: CommandInput): readonly Command[] {
  const openTabs = new Set(input.tabs.map((tab) => tab.id))
  const summaries = new Map(input.rows.map(({ ticket }) => [ticket.key, ticket.summary]))
  // A ticket tab carries its summary, so a ticket with a tab shows once, under the tabs.
  const tabs = input.tabs.map((tab): Command => {
    const detail = summaries.get(tab.id) ?? tab.folder
    return {
      id: `tab:${tab.id}`,
      section: 'tabs',
      label: tabLabel(tab),
      detail,
      textValue: [tabLabel(tab), detail ?? ''].join(' '),
      target: { kind: 'tab', tab: tab.id },
    }
  })
  const tickets = input.rows
    .filter((row) => row.section !== 'dismissed' && !openTabs.has(row.ticket.key))
    .map(({ ticket }): Command => ({
      id: `ticket:${ticket.key}`,
      section: 'tickets',
      label: ticket.key,
      detail: ticket.summary,
      textValue: `${ticket.key} ${ticket.summary}`,
      target: { kind: 'openTicket', key: ticket.key },
    }))
  const pages = PAGE_IDS.map((page): Command => ({
    id: `page:${page}`,
    section: 'pages',
    label: pageLabel(page),
    detail: null,
    textValue: pageLabel(page),
    target: { kind: 'page', page },
  }))
  const settings = input.settings.map((entry): Command => ({
    id: `settings:${entry.id}`,
    section: 'settings',
    label: entry.title,
    detail: entry.group,
    textValue: `${entry.title} ${entry.group} ${entry.keywords}`,
    target: { kind: 'settings', entry: entry.id },
  }))
  const shortcuts: Command = {
    id: 'action:shortcuts',
    section: 'actions',
    label: t('shortcuts.keyboardShortcuts'),
    detail: null,
    textValue: `${t('shortcuts.keyboardShortcuts')} ? keys`,
    target: { kind: 'shortcuts' },
  }
  return [...tabs, ...tickets, ...pages, ...settings, shortcuts]
}

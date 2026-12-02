import { Modal, SearchField, useFilter } from '@heroui/react'
import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { Autocomplete, Header, Menu, MenuItem, MenuSection, Text } from 'react-aria-components'
import { getBoard, queryKeys } from '../api/client.js'
import { useAccess } from '../api/useMe.js'
import { useWorkspace } from '../api/useWorkspace.js'
import { useTicketLauncher } from '../board/useTicketLauncher.js'
import { t } from '../i18n.js'
import type { MessageKey } from '../i18n/messages.js'
import { navigateToSettings, settingsGroups } from '../settings/settingsGroups.js'
import { ConfirmDialog } from '../ui/ConfirmDialog.js'
import { buildCommands, type Command, type CommandSection } from './commands.js'
import { navigateTo, navigateToWorkspace } from './pages.js'
import { openShortcuts } from './shortcuts.js'

const SECTION_TITLES: Readonly<Record<CommandSection, MessageKey>> = {
  tabs: 'palette.openTabs',
  tickets: 'palette.tickets',
  pages: 'palette.pages',
  settings: 'palette.settings',
  actions: 'palette.actions',
}
const SECTIONS: readonly CommandSection[] = ['tabs', 'tickets', 'pages', 'settings', 'actions']

interface CommandPaletteProps {
  readonly open: boolean
  readonly onClose: () => void
}

// Ctrl+K: type part of a ticket key or summary, a tab, a page or a setting, then Enter.
export function CommandPalette({ open, onClose }: CommandPaletteProps): React.JSX.Element {
  const { contains } = useFilter({ sensitivity: 'base' })
  const board = useQuery({ queryKey: queryKeys.board, queryFn: getBoard })
  const tabs = useWorkspace().data?.tabs
  const isRemote = useAccess().mode === 'remote'
  const launcher = useTicketLauncher()

  const commands = useMemo(() => {
    const settings = settingsGroups(isRemote).flatMap((group) =>
      group.entries.map((entry) => ({
        id: entry.id,
        title: entry.title,
        keywords: entry.keywords,
        group: group.label,
      })),
    )
    return buildCommands({ rows: board.data?.rows ?? [], tabs: tabs ?? [], settings })
  }, [board.data, tabs, isRemote])

  const run = (command: Command): void => {
    onClose()
    const { target } = command
    switch (target.kind) {
      case 'page':
        navigateTo(target.page)
        return
      case 'tab':
        navigateToWorkspace(target.tab)
        return
      case 'openTicket':
        launcher.open(target.key)
        return
      case 'settings':
        navigateToSettings(target.entry)
        return
      case 'shortcuts':
        openShortcuts()
        return
    }
  }

  const title = t('palette.goTo')
  return (
    <>
      {open ? (
        <Modal.Backdrop
          isOpen
          onOpenChange={(isOpen) => {
            if (!isOpen) {
              onClose()
            }
          }}
        >
          <Modal.Container placement="top">
            <Modal.Dialog aria-label={title} className="sm:max-w-xl">
              <Modal.Body className="p-0">
                <Autocomplete filter={contains}>
                  <SearchField autoFocus aria-label={title} variant="secondary" className="w-full">
                    <SearchField.Group>
                      <SearchField.SearchIcon />
                      <SearchField.Input placeholder={t('palette.searchHint')} />
                      <SearchField.ClearButton />
                    </SearchField.Group>
                  </SearchField>
                  <Menu
                    aria-label={title}
                    className="mt-2 max-h-[60vh] overflow-y-auto outline-none"
                    renderEmptyState={() => (
                      <p className="px-3 py-6 text-center text-sm text-muted">
                        {t('palette.nothingMatches')}
                      </p>
                    )}
                    onAction={(id) => {
                      const command = commands.find((item) => item.id === id)
                      if (command !== undefined) {
                        run(command)
                      }
                    }}
                  >
                    {SECTIONS.map((section) => {
                      const items = commands.filter((command) => command.section === section)
                      return items.length === 0 ? null : (
                        <MenuSection key={section} className="pb-1">
                          <Header className="px-3 pb-1 pt-2 text-xs font-semibold text-muted">
                            {t(SECTION_TITLES[section])}
                          </Header>
                          {items.map((command) => (
                            <MenuItem
                              key={command.id}
                              id={command.id}
                              textValue={command.textValue}
                              className="flex cursor-pointer items-baseline gap-3 rounded-lg px-3 py-1.5 text-sm outline-none data-[focused]:bg-default"
                            >
                              <Text slot="label" className="shrink-0 font-medium">
                                {command.label}
                              </Text>
                              {command.detail === null ? null : (
                                <Text slot="description" className="min-w-0 truncate text-muted">
                                  {command.detail}
                                </Text>
                              )}
                            </MenuItem>
                          ))}
                        </MenuSection>
                      )
                    })}
                  </Menu>
                </Autocomplete>
              </Modal.Body>
            </Modal.Dialog>
          </Modal.Container>
        </Modal.Backdrop>
      ) : null}
      {launcher.recreateKey === null ? null : (
        <ConfirmDialog
          message={t('board.recreateTheWorktree', { recreateKey: launcher.recreateKey })}
          confirmLabel={t('board.recreate')}
          onConfirm={launcher.confirmRecreate}
          onCancel={launcher.cancelRecreate}
        />
      )}
      {launcher.error === null ? null : (
        <ConfirmDialog
          message={launcher.error}
          confirmLabel={t('ui.close')}
          onConfirm={launcher.clearError}
          onCancel={launcher.clearError}
        />
      )}
    </>
  )
}

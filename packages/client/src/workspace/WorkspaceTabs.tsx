import type { SessionView, WorkspaceTab } from '@workmate/core'
import { Button, CloseButton, Dropdown, Header } from '@heroui/react'
import { Bars, Check, Plus } from '@gravity-ui/icons'
import { useEffect, useState } from 'react'
import { t } from '../i18n.js'
import { TAB_MENU_EVENT } from '../ui/contextMenuActions.js'
import { FolderPickerDialog } from './FolderPickerDialog.js'
import { useNarrow, useTouch } from '../shell/useNarrow.js'
import { markOfTab, markText, SessionMark, strongestMark } from './SessionMark.js'

export function folderName(folder: string | null): string {
  if (folder === null) {
    return t('workspace.devRepo')
  }
  const parts = folder.split(/[\\/]/).filter((part) => part !== '')
  return parts[parts.length - 1] ?? folder
}

export function tabLabel(tab: WorkspaceTab): string {
  return tab.kind === 'ticket' ? tab.id : folderName(tab.folder)
}

function stopPropagation(event: React.SyntheticEvent): void {
  event.stopPropagation()
}

const RECENT_PREFIX = 'recent:'
const OPEN_MORE_ITEM = 'open-more'
const CLOSE_ITEM = 'close'
const MIDDLE_BUTTON = 1

export interface MenuTicket {
  readonly key: string
  readonly summary: string
}

interface OpenMoreProps {
  readonly tickets: readonly MenuTicket[] // being worked on, without a tab
  readonly onOpenTicket: (ticketKey: string) => void
  readonly recentFolders: readonly string[]
  readonly onAdd: (folder: string | null) => void
  readonly onChooseFolder: () => void
  readonly onForget: (folder: string) => void
}

// The last row of the tab menu: a ticket or folder that has no tab yet.
function OpenMore({
  tickets,
  onOpenTicket,
  recentFolders,
  onAdd,
  onChooseFolder,
  onForget,
}: OpenMoreProps): React.JSX.Element {
  const label = t('workspace.openTicketOrFolder')
  const narrow = useNarrow()
  return (
    <Dropdown.SubmenuTrigger>
      <Dropdown.Item id={OPEN_MORE_ITEM} className="pointer-coarse:min-h-10" textValue={label}>
        <Plus aria-hidden="true" />
        <span className="flex-1">{label}</span>
        <Dropdown.SubmenuIndicator />
      </Dropdown.Item>
      {/* A phone has no room beside the menu: there it opens over it. */}
      <Dropdown.Popover {...(narrow ? { placement: 'bottom start', crossOffset: 0 } : {})}>
        <Dropdown.Menu aria-label={label}>
          {tickets.length === 0 ? null : (
            <Dropdown.Section>
              <Header>{t('workspace.ticketsInProgress')}</Header>
              {tickets.map((ticket) => (
                <Dropdown.Item
                  key={ticket.key}
                  className="pointer-coarse:min-h-10"
                  id={`ticket:${ticket.key}`}
                  textValue={`${ticket.key} ${ticket.summary}`}
                  onAction={() => {
                    onOpenTicket(ticket.key)
                  }}
                >
                  <span className="flex max-w-96 min-w-0 flex-1 items-baseline gap-2">
                    <span className="shrink-0 font-medium">{ticket.key}</span>
                    <span className="truncate text-xs text-muted">{ticket.summary}</span>
                  </span>
                </Dropdown.Item>
              ))}
            </Dropdown.Section>
          )}
          <Dropdown.Section>
            <Header>{t('workspace.folders')}</Header>
            <Dropdown.Item
              id="dev-repo"
              textValue={folderName(null)}
              onAction={() => {
                onAdd(null)
              }}
            >
              {folderName(null)}
            </Dropdown.Item>
            {recentFolders.map((folder) => (
              <Dropdown.Item
                key={folder}
                id={`${RECENT_PREFIX}${folder}`}
                className="group"
                textValue={folderName(folder)}
                onAction={() => {
                  onAdd(folder)
                }}
              >
                <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
                  <span className="truncate">{folderName(folder)}</span>
                  {/* The menu item would take the X's pointer events as a pick and open the folder, so they stop here. */}
                  <span
                    className="contents"
                    onPointerDown={stopPropagation}
                    onPointerUp={stopPropagation}
                    onMouseDown={stopPropagation}
                    onMouseUp={stopPropagation}
                    onClick={stopPropagation}
                  >
                    <CloseButton
                      aria-label={t('workspace.removeFolderFromList', {
                        name: folderName(folder),
                      })}
                      className="size-6 shrink-0 bg-transparent opacity-0 group-hover:opacity-100 group-data-[focused=true]:opacity-100 hover:bg-danger hover:text-danger-foreground focus-visible:opacity-100 pointer-coarse:size-9 pointer-coarse:opacity-100"
                      onPress={() => {
                        onForget(folder)
                      }}
                    />
                  </span>
                </span>
              </Dropdown.Item>
            ))}
            <Dropdown.Item
              id="choose"
              textValue={t('workspace.chooseAnotherFolder')}
              onAction={() => {
                onChooseFolder()
              }}
            >
              {t('workspace.chooseAnotherFolder')}
            </Dropdown.Item>
          </Dropdown.Section>
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown.SubmenuTrigger>
  )
}

// Delete on a focused recent folder forgets it. A menu item takes no key handler, but the event reaches the menu's
// wrapper through the popover's portal, and the focused item carries its id in data-key.
function forgetOnDelete(event: React.KeyboardEvent, onForget: (folder: string) => void): void {
  if (event.key !== 'Delete') {
    return
  }
  const item = menuItemOf(event)
  const key = item?.getAttribute('data-key') ?? ''
  if (item === null || !key.startsWith(RECENT_PREFIX)) {
    return
  }
  event.preventDefault()
  // Focus moves to a neighbour first: a focused item that disappears takes the focus with it and closes the menu.
  // The last item ("Choose another folder") always follows a recent folder.
  const neighbour = item.nextElementSibling ?? item.previousElementSibling
  if (neighbour instanceof HTMLElement) {
    neighbour.focus()
  }
  onForget(key.slice(RECENT_PREFIX.length))
}

function menuItemOf(event: React.SyntheticEvent): Element | null {
  return event.target instanceof Element ? event.target.closest('[data-key]') : null
}

interface WorkspaceTabsProps {
  readonly named: boolean // the open tab's name on the button, where no title beside it says it
  readonly tickets: readonly MenuTicket[] // being worked on, without a tab
  readonly onOpenTicket: (ticketKey: string) => void
  readonly tabs: readonly WorkspaceTab[]
  readonly summaries: Readonly<Record<string, string>> // ticket key -> its Jira summary
  readonly sessions: readonly SessionView[]
  readonly selectedId: string | null
  readonly recentFolders: readonly string[]
  readonly onSelect: (tabId: string) => void
  readonly onClose: (tab: WorkspaceTab) => void
  readonly onCloseOthers: (kept: WorkspaceTab) => void
  readonly onAddTerminal: (folder: string | null) => void
  readonly onForgetFolder: (folder: string) => void
}

// What tells one tab from the next: a ticket's summary, else what its first chat is about, else the folder.
function tabDetail(tab: WorkspaceTab, { summaries, sessions }: WorkspaceTabsProps): string | null {
  const title = sessions.find((session) => session.name === tab.sessions[0])?.title ?? null
  return summaries[tab.id] ?? title ?? tab.folder
}

// One button in the top bar for every tab, so none takes width from the chat; its menu also opens another one, and a
// middle click on a tab there closes it, as in a browser. Its mark is what the other tabs are
// up to: the open one shows for itself.
function TabPicker(props: WorkspaceTabsProps): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [choosing, setChoosing] = useState(false)
  // No middle button there: the open tab gets a Close row.
  const touch = useTouch()
  const { tabs, selectedId, sessions } = props
  const picked = tabs.find((tab) => tab.id === selectedId) ?? null
  const label = picked === null ? t('workspace.workspaceTabs') : tabLabel(picked)
  const mark = strongestMark(
    tabs.filter((tab) => tab.id !== selectedId).map((tab) => markOfTab(tab, sessions)),
  )
  // A menu item takes no mouse handler; as with Delete, the event comes through the portal.
  function closeOnMiddleClick(event: React.MouseEvent): void {
    const key = menuItemOf(event)?.getAttribute('data-key')
    const tab = tabs.find((candidate) => candidate.id === key)
    if (event.button !== MIDDLE_BUTTON || tab === undefined) {
      return
    }
    event.preventDefault()
    setOpen(false)
    props.onClose(tab)
  }
  return (
    <div
      className="flex min-w-0"
      // Read by the right-click menu (ui/contextMenu.ts): it acts on the open tab.
      data-tab-id={picked?.id}
      data-ticket-key={picked?.kind === 'ticket' ? picked.id : undefined}
      onKeyDownCapture={(event) => {
        forgetOnDelete(event, props.onForgetFolder)
      }}
      onMouseDown={(event) => {
        // No autoscroll cursor.
        if (event.button === MIDDLE_BUTTON) {
          event.preventDefault()
        }
      }}
      onAuxClick={closeOnMiddleClick}
    >
      <Dropdown isOpen={open} onOpenChange={setOpen}>
        <Button
          variant="secondary"
          className={`relative min-w-0 max-w-full gap-1.5${props.named ? '' : ' px-2.5'}`}
          aria-label={`${t('workspace.workspaceTabs')}: ${label}`}
          aria-description={markText(mark) ?? undefined}
        >
          <Bars className="shrink-0" aria-hidden="true" />
          {props.named ? <span className="truncate">{label}</span> : null}
          <SessionMark mark={mark} />
        </Button>
        <Dropdown.Popover placement="bottom start">
          <Dropdown.Menu
            aria-label={t('workspace.workspaceTabs')}
            onAction={(key) => {
              if (key === CLOSE_ITEM) {
                if (picked !== null) {
                  props.onClose(picked)
                }
                return
              }
              if (key !== OPEN_MORE_ITEM) {
                props.onSelect(String(key))
              }
            }}
          >
            {[
              ...tabs.map((tab) => {
                const tabMark = markOfTab(tab, sessions)
                const detail = tabDetail(tab, props)
                return (
                  <Dropdown.Item
                    key={tab.id}
                    id={tab.id}
                    className="pointer-coarse:min-h-10"
                    textValue={[tabLabel(tab), detail, markText(tabMark)]
                      .filter((part) => part !== null)
                      .join(' ')}
                  >
                    <span className="flex w-96 max-w-[70vw] min-w-0 flex-1 items-center gap-2">
                      <span className="shrink-0 font-medium">{tabLabel(tab)}</span>
                      <span className="min-w-0 flex-1 truncate text-xs text-muted">{detail}</span>
                      <SessionMark mark={tabMark} />
                    </span>
                    {tab.id === selectedId ? <Check aria-hidden="true" /> : null}
                  </Dropdown.Item>
                )
              }),
              <OpenMore
                key={OPEN_MORE_ITEM}
                tickets={props.tickets}
                onOpenTicket={props.onOpenTicket}
                recentFolders={props.recentFolders}
                onAdd={props.onAddTerminal}
                onChooseFolder={() => {
                  setChoosing(true)
                }}
                onForget={props.onForgetFolder}
              />,
              ...(picked === null || !(touch || props.named)
                ? []
                : [
                    <Dropdown.Item
                      key={CLOSE_ITEM}
                      id={CLOSE_ITEM}
                      variant="danger"
                      className="text-danger"
                      textValue={t('workspace.close5', { tab: tabLabel(picked) })}
                    >
                      {t('workspace.close5', { tab: tabLabel(picked) })}
                    </Dropdown.Item>,
                  ]),
            ]}
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
      {choosing ? (
        <FolderPickerDialog
          startPath={props.recentFolders[0] ?? null}
          onChoose={(folder) => {
            setChoosing(false)
            props.onAddTerminal(folder)
          }}
          onClose={() => {
            setChoosing(false)
          }}
        />
      ) : null}
    </div>
  )
}

export function WorkspaceTabs(props: WorkspaceTabsProps): React.JSX.Element {
  const { tabs, selectedId, onClose, onCloseOthers } = props
  const picked = tabs.find((tab) => tab.id === selectedId)
  // Close tab / Close other tabs from the button's right-click menu (ui/contextMenuActions.ts).
  useEffect(() => {
    function onTabMenu(event: Event): void {
      if (!(event instanceof CustomEvent) || picked === undefined) {
        return
      }
      if (event.detail === 'close') {
        onClose(picked)
      } else if (event.detail === 'closeOthers') {
        onCloseOthers(picked)
      }
    }
    window.addEventListener(TAB_MENU_EVENT, onTabMenu)
    return () => {
      window.removeEventListener(TAB_MENU_EVENT, onTabMenu)
    }
  }, [picked, onClose, onCloseOthers])
  return <TabPicker {...props} />
}

import type { SessionView, WorkspaceTab } from '@workmate/core'
import { Button, CloseButton, Dropdown, Header } from '@heroui/react'
import { Check, ChevronDown, Plus } from '@gravity-ui/icons'
import { useEffect, useState } from 'react'
import { t } from '../i18n.js'
import { TAB_MENU_EVENT } from '../ui/contextMenuActions.js'
import { SEGMENT_GROUP, SEGMENT_SELECTED } from '../ui/segmentedStyle.js'
import { FolderPickerDialog } from './FolderPickerDialog.js'
import { Tip } from '../ui/Tip.js'
import { markOfTab, markText, SessionMark, strongestMark } from './SessionMark.js'
import { useNarrow } from '../shell/useNarrow.js'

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

export interface MenuTicket {
  readonly key: string
  readonly summary: string
}

interface AddMenuProps {
  readonly tickets: readonly MenuTicket[] // being worked on, without a tab
  readonly onOpenTicket: (ticketKey: string) => void
  readonly recentFolders: readonly string[]
  readonly onAdd: (folder: string | null) => void
  readonly onForget: (folder: string) => void
}

function AddMenu({
  tickets,
  onOpenTicket,
  recentFolders,
  onAdd,
  onForget,
}: AddMenuProps): React.JSX.Element {
  const [picking, setPicking] = useState(false)

  function pick(folder: string | null): void {
    setPicking(false)
    onAdd(folder)
  }

  // Delete on a focused recent folder forgets it. A menu item takes no key handler, but the event reaches this div
  // through the popover's portal, and the focused item carries its id in data-key.
  function forgetOnDelete(event: React.KeyboardEvent): void {
    if (event.key !== 'Delete' || !(event.target instanceof HTMLElement)) {
      return
    }
    const item = event.target.closest('[data-key]')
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

  return (
    <div className="flex items-center gap-1" onKeyDownCapture={forgetOnDelete}>
      <Dropdown>
        <Button isIconOnly variant="secondary" aria-label={t('workspace.openTicketOrFolder')}>
          <Tip className="flex" content={t('workspace.openTicketOrFolder')}>
            <Plus />
          </Tip>
        </Button>
        <Dropdown.Popover>
          <Dropdown.Menu aria-label={t('workspace.openTicketOrFolder')}>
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
                  pick(null)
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
                    pick(folder)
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
                  setPicking(true)
                }}
              >
                {t('workspace.chooseAnotherFolder')}
              </Dropdown.Item>
            </Dropdown.Section>
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
      {picking ? (
        <FolderPickerDialog
          startPath={recentFolders[0] ?? null}
          onChoose={pick}
          onClose={() => {
            setPicking(false)
          }}
        />
      ) : null}
    </div>
  )
}

interface WorkspaceTabsProps {
  readonly tickets: readonly MenuTicket[] // offered by the + menu
  readonly onOpenTicket: (ticketKey: string) => void
  readonly tabs: readonly WorkspaceTab[]
  readonly sessions: readonly SessionView[]
  readonly selectedId: string | null
  readonly recentFolders: readonly string[]
  readonly onSelect: (tabId: string) => void
  readonly onClose: (tab: WorkspaceTab) => void
  readonly onCloseOthers: (kept: WorkspaceTab) => void
  readonly onAddTerminal: (folder: string | null) => void
  readonly onForgetFolder: (folder: string) => void
  readonly onMove: (tabId: string, index: number) => void // drag a tab onto another to take its place
}

// The strip does not wrap or show a scrollbar; the open tab is brought into view instead.
function scrollIntoView(element: HTMLElement | null): void {
  // jsdom has no scrollIntoView, so the call is guarded.
  if (element !== null && typeof element.scrollIntoView === 'function') {
    element.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
}

const CLOSE_ITEM = 'close'

// The hover hint: the folder or key, what its chats are about, and what they are up to.
function tabHint(tab: WorkspaceTab, sessions: readonly SessionView[]): string {
  const titles = sessions
    .filter((session) => tab.sessions.includes(session.name))
    .map((session) => session.title)
  return [tab.folder ?? tabLabel(tab), ...titles, markText(markOfTab(tab, sessions))]
    .filter((line) => line !== null)
    .join('\n')
}

// A phone fits two tabs at most, and a strip that scrolls sideways does not show it can: one list holds them all.
function TabPicker(props: WorkspaceTabsProps): React.JSX.Element {
  const { tabs, selectedId, sessions } = props
  const picked = tabs.find((tab) => tab.id === selectedId) ?? null
  const isWaiting = (tab: WorkspaceTab): boolean => {
    const mark = markOfTab(tab, sessions)
    return mark === 'needsYou' || mark === 'finished'
  }
  const label = picked === null ? t('workspace.workspaceTabs') : tabLabel(picked)
  return (
    <Dropdown>
      <Button
        variant="secondary"
        className="min-w-0 max-w-full gap-1.5"
        aria-label={`${t('workspace.workspaceTabs')}: ${label}`}
        data-waiting={String(tabs.some((tab) => tab.id !== selectedId && isWaiting(tab)))}
      >
        <span className="truncate">{label}</span>
        <SessionMark mark={strongestMark(tabs.map((tab) => markOfTab(tab, sessions)))} />
        <ChevronDown className="shrink-0" aria-hidden="true" />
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
            props.onSelect(String(key))
          }}
        >
          {[
            ...tabs.map((tab) => (
              <Dropdown.Item key={tab.id} id={tab.id} textValue={tabLabel(tab)}>
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  <span className="truncate">{tabLabel(tab)}</span>
                  <SessionMark mark={markOfTab(tab, sessions)} />
                </span>
                {tab.id === selectedId ? <Check aria-hidden="true" /> : null}
              </Dropdown.Item>
            )),
            ...(picked === null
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
  )
}

export function WorkspaceTabs(props: WorkspaceTabsProps): React.JSX.Element {
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const narrow = useNarrow()
  const { tabs, onClose, onCloseOthers } = props
  // Close tab / Close other tabs from a tab's right-click menu (ui/contextMenuActions.ts).
  useEffect(() => {
    function onTabMenu(event: Event): void {
      const holder = event.target instanceof Element ? event.target.closest('[data-tab-id]') : null
      const tab = tabs.find((candidate) => candidate.id === holder?.getAttribute('data-tab-id'))
      if (!(event instanceof CustomEvent) || tab === undefined) {
        return
      }
      if (event.detail === 'close') {
        onClose(tab)
      } else if (event.detail === 'closeOthers') {
        onCloseOthers(tab)
      }
    }
    window.addEventListener(TAB_MENU_EVENT, onTabMenu)
    return () => {
      window.removeEventListener(TAB_MENU_EVENT, onTabMenu)
    }
  }, [tabs, onClose, onCloseOthers])
  if (narrow) {
    return (
      <div className="flex min-w-0 items-center gap-1">
        <TabPicker {...props} />
        <AddMenu
          tickets={props.tickets}
          onOpenTicket={props.onOpenTicket}
          recentFolders={props.recentFolders}
          onAdd={props.onAddTerminal}
          onForget={props.onForgetFolder}
        />
      </div>
    )
  }
  return (
    <div className="flex min-w-0 items-center gap-1">
      <div
        // One track like every other row of choices; the selected tab is the raised segment.
        className={`${SEGMENT_GROUP} min-w-0 items-center [scrollbar-width:none]`}
        // A group of buttons, not a tablist: each tab carries a close button, which a tablist may not hold.
        role="group"
        aria-label={t('workspace.workspaceTabs')}
      >
        {props.tabs.map((tab, index) => {
          const selected = tab.id === props.selectedId
          const mark = markOfTab(tab, props.sessions)
          return (
            <div
              key={tab.id}
              // Read by the right-click menu (ui/contextMenu.ts).
              data-tab-id={tab.id}
              data-ticket-key={tab.kind === 'ticket' ? tab.id : undefined}
              ref={selected ? scrollIntoView : undefined}
              draggable
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData('text/plain', tab.id)
                setDragging(tab.id)
              }}
              onDragOver={(event) => {
                if (dragging !== null && dragging !== tab.id) {
                  event.preventDefault()
                  setOver(tab.id)
                }
              }}
              onDrop={(event) => {
                event.preventDefault()
                if (dragging !== null && dragging !== tab.id) {
                  props.onMove(dragging, index)
                }
                setDragging(null)
                setOver(null)
              }}
              onDragEnd={() => {
                setDragging(null)
                setOver(null)
              }}
              // A middle click closes the tab, as in a browser; mousedown is held so no autoscroll starts.
              onMouseDown={(event) => {
                if (event.button === 1) {
                  event.preventDefault()
                }
              }}
              onAuxClick={(event) => {
                if (event.button === 1) {
                  event.preventDefault()
                  props.onClose(tab)
                }
              }}
              className={`flex h-8 pointer-coarse:h-10 shrink-0 items-center min-[720px]:w-40 min-[720px]:min-w-24 min-[720px]:shrink relative rounded-md px-3 text-sm transition-colors duration-150 ${selected ? 'pointer-coarse:px-10' : ''}${
                dragging === tab.id ? ' opacity-50' : ''
              }${
                selected
                  ? ` ${SEGMENT_SELECTED}`
                  : over === tab.id
                    ? ' bg-default'
                    : ' text-muted hover:bg-surface hover:text-foreground'
              }`}
            >
              <Tip
                className="flex min-w-0 flex-1 self-stretch"
                content={tabHint(tab, props.sessions)}
              >
                <button
                  type="button"
                  aria-current={selected ? 'true' : undefined}
                  aria-description={markText(mark) ?? undefined}
                  className="flex w-full min-w-0 items-center justify-center gap-1.5 self-stretch"
                  onClick={() => {
                    props.onSelect(tab.id)
                  }}
                >
                  <span className="truncate">{tabLabel(tab)}</span>
                  <SessionMark mark={mark} />
                </button>
              </Tip>
              {/* A mouse closes a tab with a middle click, so a PC shows no X. A touch screen has no middle click: its
                  picked tab keeps one, out of the flow so the label still centers on the whole tab. */}
              {selected ? (
                <CloseButton
                  className="absolute right-0.5 top-1/2 hidden size-9 -translate-y-1/2 bg-transparent pointer-coarse:flex hover:bg-danger hover:text-danger-foreground"
                  aria-label={t('workspace.close5', { tab: tabLabel(tab) })}
                  onPress={() => {
                    props.onClose(tab)
                  }}
                />
              ) : null}
            </div>
          )
        })}
      </div>
      <AddMenu
        tickets={props.tickets}
        onOpenTicket={props.onOpenTicket}
        recentFolders={props.recentFolders}
        onAdd={props.onAddTerminal}
        onForget={props.onForgetFolder}
      />
    </div>
  )
}

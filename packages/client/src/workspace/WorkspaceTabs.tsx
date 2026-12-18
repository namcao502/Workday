import type { SessionView, WorkspaceTab } from '@workday/core'
import { Button, CloseButton, Dropdown } from '@heroui/react'
import { Plus } from '@gravity-ui/icons'
import { useState } from 'react'
import { t } from '../i18n.js'
import { SEGMENT_GROUP, SEGMENT_SELECTED } from '../ui/segmentedStyle.js'
import { FolderPickerDialog } from './FolderPickerDialog.js'
import { Tip } from '../ui/Tip.js'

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

interface AddMenuProps {
  readonly recentFolders: readonly string[]
  readonly onAdd: (folder: string | null) => void
  readonly onForget: (folder: string) => void
}

function AddTerminalMenu({ recentFolders, onAdd, onForget }: AddMenuProps): React.JSX.Element {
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
        <Button isIconOnly variant="secondary" aria-label={t('workspace.newTerminal')}>
          <Plus />
        </Button>
        <Dropdown.Popover>
          <Dropdown.Menu>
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
                      aria-label={t('workspace.removeFolderFromList', { name: folderName(folder) })}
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
  readonly tabs: readonly WorkspaceTab[]
  readonly sessions: readonly SessionView[]
  readonly selectedId: string | null
  readonly recentFolders: readonly string[]
  readonly onSelect: (tabId: string) => void
  readonly onClose: (tab: WorkspaceTab) => void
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

export function WorkspaceTabs(props: WorkspaceTabsProps): React.JSX.Element {
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const waiting = new Set(
    props.sessions.filter((session) => session.wait !== null).map((session) => session.name),
  )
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
          return (
            <div
              key={tab.id}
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
              className={`flex h-8 pointer-coarse:h-10 shrink-0 items-center min-[720px]:w-40 min-[720px]:min-w-24 min-[720px]:shrink group relative rounded-md px-7 text-sm transition-colors duration-150 ${selected ? 'pointer-coarse:px-10' : 'pointer-coarse:px-3'}${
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
                content={tab.folder ?? tabLabel(tab)}
              >
                <button
                  type="button"
                  aria-current={selected ? 'true' : undefined}
                  className="flex w-full min-w-0 items-center justify-center gap-1.5 self-stretch"
                  onClick={() => {
                    props.onSelect(tab.id)
                  }}
                >
                  <span className="truncate">{tabLabel(tab)}</span>
                  {tab.sessions.some((name) => waiting.has(name)) ? (
                    <span
                      className="size-2 flex-none rounded-full bg-danger"
                      data-testid="tab-dot"
                      aria-hidden="true"
                    />
                  ) : null}
                </button>
              </Tip>
              {/* Out of the flow, so the label centers on the whole tab. Only the picked tab shows it at rest; another
                  shows it under the pointer or keyboard focus, as in a browser, so on a touch screen it keeps no room. */}
              <CloseButton
                className={`absolute right-0.5 top-1/2 size-6 -translate-y-1/2 bg-transparent pointer-coarse:size-9 hover:bg-danger hover:text-danger-foreground ${selected ? '' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'}`}
                aria-label={t('workspace.close5', { tab: tabLabel(tab) })}
                onPress={() => {
                  props.onClose(tab)
                }}
              />
            </div>
          )
        })}
      </div>
      <AddTerminalMenu
        recentFolders={props.recentFolders}
        onAdd={props.onAddTerminal}
        onForget={props.onForgetFolder}
      />
    </div>
  )
}

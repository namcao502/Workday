import { Alert, Dropdown, Separator } from '@heroui/react'
import { useQueryClient } from '@tanstack/react-query'
import { Fragment, useEffect, useRef, useState } from 'react'
import { t } from '../i18n.js'
import { softRefresh } from '../shell/softRefresh.js'
import { menuItemsFor, menuTargetOf, type MenuItemId, type MenuTarget } from './contextMenu.js'
import { runMenuItem } from './contextMenuActions.js'

const FAILURE_MS = 4000

interface OpenMenu {
  readonly id: number // a new right click remounts the menu at its own point
  readonly x: number
  readonly y: number
  readonly target: MenuTarget
  readonly groups: readonly (readonly MenuItemId[])[]
}

const LABELS: Readonly<Record<MenuItemId, () => string>> = {
  revealFile: () => t('workspace.showInExplorer'),
  openFileInVsCode: () => t('workspace.openInVsCode'),
  copyFilePath: () => t('ui.copyFullPath'),
  copyRelativePath: () => t('ui.copyRelativePath'),
  closeTab: () => t('ui.closeTab'),
  closeOtherTabs: () => t('ui.closeOtherTabs'),
  revealTab: () => t('workspace.showInExplorer'),
  openTabInVsCode: () => t('workspace.openInVsCode'),
  openTicketOnJira: () => t('board.openInJira'),
  copyTicketKey: () => t('ui.copyTicketKey'),
  copyTicketLink: () => t('ui.copyTicketLink'),
  openTicketInWorkspace: () => t('ui.openTicketInWorkspace'),
  markNoticeRead: () => t('ui.markNoticeRead'),
  copyCode: () => t('ui.copyCode'),
  copyMessage: () => t('ui.copyMessage'),
  copyMarkdown: () => t('ui.copyMarkdown'),
  quoteMessage: () => t('ui.quoteMessage'),
  rewindHere: () => t('workspace.rewindFilesToHere'),
  openLink: () => t('ui.openLink'),
  copyLink: () => t('ui.copyLink'),
  copyImage: () => t('ui.copyImage'),
  cut: () => t('ui.cut'),
  copy: () => t('ui.copy'),
  paste: () => t('ui.paste'),
  selectAll: () => t('ui.selectAll'),
  refresh: () => t('ui.refresh'),
}

// A long press on a phone keeps the system menu, which carries the text selection handles.
function isTouch(event: MouseEvent): boolean {
  return 'pointerType' in event && event.pointerType === 'touch'
}

function isMenuItemId(key: unknown): key is MenuItemId {
  return typeof key === 'string' && key in LABELS
}

// The app's own right-click menu, for the whole page. Shift+right click still opens the browser's (Inspect).
export function ContextMenuHost(): React.JSX.Element | null {
  const queryClient = useQueryClient()
  const [menu, setMenu] = useState<OpenMenu | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const nextId = useRef(0)

  useEffect(() => {
    function onContextMenu(event: MouseEvent): void {
      if (event.shiftKey || event.defaultPrevented || isTouch(event)) {
        return
      }
      event.preventDefault()
      const target = menuTargetOf(event.target)
      nextId.current += 1
      setMenu({
        id: nextId.current,
        x: event.clientX,
        y: event.clientY,
        target,
        groups: menuItemsFor(target),
      })
    }
    document.addEventListener('contextmenu', onContextMenu)
    return () => {
      document.removeEventListener('contextmenu', onContextMenu)
    }
  }, [])

  useEffect(() => {
    if (failure === null) {
      return undefined
    }
    const timer = setTimeout(() => {
      setFailure(null)
    }, FAILURE_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [failure])

  function run(id: MenuItemId, target: MenuTarget): void {
    setMenu(null)
    if (id === 'refresh') {
      softRefresh(queryClient)
      return
    }
    runMenuItem(id, target, queryClient).catch((error: unknown) => {
      const reason = error instanceof Error ? error.message : String(error)
      setFailure(t('ui.couldNotDoThat', { reason }))
    })
  }

  return (
    <>
      {menu === null ? null : (
        <Dropdown
          key={menu.id}
          isOpen
          onOpenChange={(open) => {
            if (!open) {
              setMenu(null)
              menu.target.editable?.element.focus()
            }
          }}
        >
          <Dropdown.Trigger
            aria-hidden
            excludeFromTabOrder
            className="pointer-events-none fixed size-px opacity-0"
            style={{ left: menu.x, top: menu.y }}
          />
          <Dropdown.Popover placement="bottom start" offset={2} className="min-w-44">
            <Dropdown.Menu
              aria-label={t('ui.contextMenu')}
              onAction={(key) => {
                if (isMenuItemId(key)) {
                  run(key, menu.target)
                }
              }}
            >
              {menu.groups.map((group, index) => (
                <Fragment key={group.join()}>
                  {index === 0 ? null : <Separator />}
                  {group.map((id) => (
                    <Dropdown.Item key={id} id={id} textValue={LABELS[id]()}>
                      {LABELS[id]()}
                    </Dropdown.Item>
                  ))}
                </Fragment>
              ))}
            </Dropdown.Menu>
          </Dropdown.Popover>
        </Dropdown>
      )}
      {failure === null ? null : (
        <Alert status="danger" className="fixed bottom-6 left-1/2 z-50 w-auto -translate-x-1/2">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>{failure}</Alert.Title>
          </Alert.Content>
        </Alert>
      )}
    </>
  )
}

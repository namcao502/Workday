import type { QueryClient } from '@tanstack/react-query'
import { queryKeys } from '../api/client.js'
import { markNoticeRead } from '../api/noticeApi.js'
import {
  getFiles,
  openInVsCode,
  openTicket,
  revealTreeFile,
  treeFilePath,
} from '../api/workspaceApi.js'
import { errorText } from '../errors.js'
import { t } from '../i18n.js'
import { navigateToWorkspace } from '../shell/pages.js'
import type { EditableTarget, MenuItemId, MenuTarget, TabTarget } from './contextMenu.js'

// Sent on a workspace tab (it bubbles to the tab bar), detail 'close' or 'closeOthers'.
export const TAB_MENU_EVENT = 'workmate:tab-menu'
export type TabMenuAction = 'close' | 'closeOthers'
// Sent on a chat message (it bubbles to its chat), detail the text to quote into the input.
export const QUOTE_EVENT = 'workmate:quote-message'

// Puts focus and the selection back where they were when the menu opened; the menu took both.
function restoreSelection(editable: EditableTarget): void {
  const { element } = editable
  element.focus()
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    if (editable.start !== null && editable.end !== null) {
      element.setSelectionRange(editable.start, editable.end)
    }
    return
  }
  if (editable.range !== null) {
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(editable.range)
  }
}

// execCommand is deprecated but is the only edit that fires the input event React listens to and keeps Ctrl+Z.
function runEditCommand(command: 'insertText' | 'delete', text?: string): void {
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- see above
  if (typeof document.execCommand !== 'function') {
    throw new Error('This browser cannot edit the field.')
  }
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- see above
  document.execCommand(command, false, text)
}

function selectAll(editable: EditableTarget): void {
  const { element } = editable
  element.focus()
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    element.select()
    return
  }
  const range = document.createRange()
  range.selectNodeContents(element)
  const selection = window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
}

// The clipboard takes PNG only, so any other image is redrawn as one.
async function copyImage(source: string): Promise<void> {
  const response = await fetch(source)
  if (!response.ok) {
    throw new Error(`The image answered ${String(response.status)}.`)
  }
  const blob = await response.blob()
  const png = blob.type === 'image/png' ? blob : await toPng(blob)
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
}

async function toPng(blob: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(blob)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0)
  return new Promise((resolve, reject) => {
    canvas.toBlob((png) => {
      if (png === null) {
        reject(new Error('The image could not be converted to PNG.'))
      } else {
        resolve(png)
      }
    }, 'image/png')
  })
}

function sendTabAction(tab: TabTarget | null, action: TabMenuAction): void {
  tab?.element.dispatchEvent(new CustomEvent(TAB_MENU_EVENT, { detail: action, bubbles: true }))
}

// Every folder of the tab (a ticket can have a worktree per repo), each in its own Explorer window.
async function revealTab(tabId: string): Promise<void> {
  const groups = await getFiles(tabId)
  const outcomes = await Promise.all(groups.map((group) => revealTreeFile(tabId, group.id, '')))
  if (outcomes.some((outcome) => outcome !== 'shown')) {
    throw new Error(t('workspace.explorerFailed'))
  }
}

async function openTicketInWorkspace(key: string, queryClient: QueryClient): Promise<void> {
  const outcome = await openTicket(key, false)
  if ('confirmRecreate' in outcome) {
    throw new Error(t('ui.worktreeGoneOpenFromBoard'))
  }
  if (!outcome.ok) {
    throw new Error(errorText(outcome.error))
  }
  await queryClient.invalidateQueries({ queryKey: queryKeys.workspace })
  navigateToWorkspace(key)
}

// What the message shows, as text: its body, without the buttons under it. jsdom has no innerText.
function shownText(message: HTMLElement): string {
  const element = message.querySelector<HTMLElement>('[data-chat-body]') ?? message
  const text = typeof element.innerText === 'string' ? element.innerText : element.textContent
  return text.trim()
}

function copy(text: string): Promise<void> {
  return navigator.clipboard.writeText(text)
}

// Items on what was clicked: a file, tab, ticket, notice or chat message. False: not one of them.
async function runTargetItem(
  id: MenuItemId,
  target: MenuTarget,
  queryClient: QueryClient,
): Promise<boolean> {
  const { file, tab, ticket, message } = target
  switch (id) {
    case 'copyFilePath':
      if (file !== null) {
        await copy(await treeFilePath(file.tabId, file.group, file.path))
      }
      return true
    case 'copyRelativePath':
      await copy(file?.path ?? '')
      return true
    case 'closeTab':
      sendTabAction(tab, 'close')
      return true
    case 'closeOtherTabs':
      sendTabAction(tab, 'closeOthers')
      return true
    case 'revealTab':
      if (tab !== null) {
        await revealTab(tab.id)
      }
      return true
    case 'openTabInVsCode':
      if (tab !== null) {
        await openInVsCode(tab.id)
      }
      return true
    case 'openTicketOnJira':
      if (ticket?.url != null) {
        window.open(ticket.url, '_blank', 'noopener')
      }
      return true
    case 'copyTicketKey':
      await copy(ticket?.key ?? '')
      return true
    case 'copyTicketLink':
      await copy(ticket?.url ?? '')
      return true
    case 'openTicketInWorkspace':
      if (ticket !== null) {
        await openTicketInWorkspace(ticket.key, queryClient)
      }
      return true
    case 'markNoticeRead':
      if (target.notice !== null) {
        queryClient.setQueryData(queryKeys.notices, await markNoticeRead(target.notice.id))
      }
      return true
    case 'copyCode':
      await copy(target.code ?? '')
      return true
    case 'copyMessage':
      await copy(message === null ? '' : shownText(message.element))
      return true
    case 'copyMarkdown':
      await copy(message?.markdown ?? '')
      return true
    case 'quoteMessage':
      message?.element.dispatchEvent(
        new CustomEvent(QUOTE_EVENT, { detail: message.markdown, bubbles: true }),
      )
      return true
    case 'rewindHere':
      // The message's own button, so the chat's confirm step runs as for a click.
      message?.element.querySelector<HTMLElement>('[data-rewind-button]')?.click()
      return true
    default:
      return false
  }
}

// Runs one menu item; refresh is the caller's (it needs the query client).
export async function runMenuItem(
  id: Exclude<MenuItemId, 'refresh'>,
  target: MenuTarget,
  queryClient: QueryClient,
): Promise<void> {
  if (await runTargetItem(id, target, queryClient)) {
    return
  }
  const { editable, link, file } = target
  switch (id) {
    case 'revealFile':
      if (file !== null && (await revealTreeFile(file.tabId, file.group, file.path)) !== 'shown') {
        throw new Error(t('workspace.explorerFailed'))
      }
      return
    case 'openFileInVsCode':
      if (file !== null) {
        await openInVsCode(file.tabId, file.group, file.path)
      }
      return
    case 'openLink':
      // A real click, so the link's own handler (an in-app route, a new window) decides.
      link?.click()
      return
    case 'copyLink':
      await navigator.clipboard.writeText(link?.href ?? '')
      return
    case 'copyImage':
      await copyImage(target.imageSource ?? '')
      return
    case 'copy':
      await navigator.clipboard.writeText(target.selectedText)
      return
    case 'cut':
      if (editable !== null) {
        await navigator.clipboard.writeText(target.selectedText)
        restoreSelection(editable)
        runEditCommand('delete')
      }
      return
    case 'paste':
      if (editable !== null) {
        const text = await navigator.clipboard.readText()
        restoreSelection(editable)
        runEditCommand('insertText', text)
      }
      return
    case 'selectAll':
      if (editable !== null) {
        selectAll(editable)
      }
      return
    default:
      return
  }
}

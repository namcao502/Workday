import { openInVsCode, revealTreeFile } from '../api/workspaceApi.js'
import { t } from '../i18n.js'
import type { EditableTarget, MenuItemId, MenuTarget } from './contextMenu.js'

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

// Runs one menu item; refresh is the caller's (it needs the query client).
export async function runMenuItem(
  id: Exclude<MenuItemId, 'refresh'>,
  target: MenuTarget,
): Promise<void> {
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
  }
}

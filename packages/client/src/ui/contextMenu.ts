// What a right click landed on, and which items the app's own context menu offers for it.

export type EditableElement = HTMLInputElement | HTMLTextAreaElement | HTMLElement

export interface EditableTarget {
  readonly element: EditableElement
  readonly readOnly: boolean
  // The selection inside the field when the menu opened, so an item can put it back after the menu took focus.
  readonly start: number | null
  readonly end: number | null
  readonly range: Range | null
}

// A row of a tab's Files / Changes tree: a file or a folder inside one of its groups.
export interface FileTarget {
  readonly tabId: string
  readonly group: string
  readonly path: string
}

export interface MenuTarget {
  readonly file: FileTarget | null
  readonly editable: EditableTarget | null
  readonly selectedText: string
  readonly link: HTMLAnchorElement | null
  readonly imageSource: string | null
}

export type MenuItemId =
  | 'revealFile'
  | 'openFileInVsCode'
  | 'openLink'
  | 'copyLink'
  | 'copyImage'
  | 'cut'
  | 'copy'
  | 'paste'
  | 'selectAll'
  | 'refresh'

// Input types that hold text; a checkbox or a button gets the page menu.
const TEXT_INPUT_TYPES: ReadonlySet<string> = new Set([
  'text',
  'search',
  'url',
  'tel',
  'email',
  'password',
  'number',
])

function editableOf(element: Element): EditableTarget | null {
  if (element instanceof HTMLTextAreaElement) {
    return fieldTarget(element, element.readOnly || element.disabled)
  }
  if (element instanceof HTMLInputElement) {
    if (!TEXT_INPUT_TYPES.has(element.type)) {
      return null
    }
    return fieldTarget(element, element.readOnly || element.disabled)
  }
  const host = element.closest('[contenteditable]')
  if (host instanceof HTMLElement && host.isContentEditable) {
    const selection = window.getSelection()
    const range =
      selection !== null && selection.rangeCount !== 0 ? selection.getRangeAt(0).cloneRange() : null
    return { element: host, readOnly: false, start: null, end: null, range }
  }
  return null
}

function fieldTarget(
  element: HTMLInputElement | HTMLTextAreaElement,
  readOnly: boolean,
): EditableTarget {
  // A number or email input has no selection API: reading it throws in some engines.
  let start: number | null = null
  let end: number | null = null
  try {
    start = element.selectionStart
    end = element.selectionEnd
  } catch {
    // Left null: the field has no caret to put back.
  }
  return { element, readOnly, start, end, range: null }
}

function selectedTextOf(editable: EditableTarget | null): string {
  const element = editable?.element
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    const start = editable?.start ?? null
    const end = editable?.end ?? null
    return start !== null && end !== null ? element.value.slice(start, end) : ''
  }
  return window.getSelection()?.toString() ?? ''
}

function fileOf(element: Element): FileTarget | null {
  const row = element.closest('[data-file-path]')
  const group = row === null ? null : row.closest('[data-file-group]')
  if (row === null || group === null) {
    return null
  }
  const tabId = group.getAttribute('data-file-tab')
  const groupId = group.getAttribute('data-file-group')
  const path = row.getAttribute('data-file-path')
  if (tabId === null || groupId === null || path === null) {
    return null
  }
  return { tabId, group: groupId, path }
}

export function menuTargetOf(target: EventTarget | null): MenuTarget {
  const element = target instanceof Element ? target : null
  const editable = element === null ? null : editableOf(element)
  const anchor = element?.closest('a[href]') ?? null
  const image = element instanceof HTMLImageElement && element.src !== '' ? element.src : null
  return {
    file: element === null ? null : fileOf(element),
    editable,
    selectedText: selectedTextOf(editable),
    link: anchor instanceof HTMLAnchorElement ? anchor : null,
    imageSource: image,
  }
}

// Grouped: what was clicked (link, image), then editing, then the page. An empty group is left out.
export function menuItemsFor(target: MenuTarget): readonly (readonly MenuItemId[])[] {
  const clicked: MenuItemId[] = []
  if (target.file !== null) {
    clicked.push('revealFile', 'openFileInVsCode')
  }
  if (target.link !== null) {
    clicked.push('openLink', 'copyLink')
  }
  if (target.imageSource !== null) {
    clicked.push('copyImage')
  }
  const hasSelection = target.selectedText !== ''
  const editing: MenuItemId[] = []
  if (target.editable !== null) {
    const canEdit = !target.editable.readOnly
    if (canEdit && hasSelection) {
      editing.push('cut')
    }
    if (hasSelection) {
      editing.push('copy')
    }
    if (canEdit) {
      editing.push('paste')
    }
    editing.push('selectAll')
  } else if (hasSelection) {
    editing.push('copy')
  }
  return [clicked, editing, ['refresh' as const]].filter((group) => group.length !== 0)
}

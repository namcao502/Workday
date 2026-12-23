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

// A ticket key shown anywhere (a key pill, a workspace tab); url is null where the page has no Jira link.
export interface TicketTarget {
  readonly key: string
  readonly url: string | null
}

// A workspace tab; its tab bar does the closing, through an event on this element.
export interface TabTarget {
  readonly element: HTMLElement
  readonly id: string
}

// A chat message: its raw text (Markdown for Claude) and whether its rewind button is there.
export interface MessageTarget {
  readonly element: HTMLElement
  readonly markdown: string
  readonly fromClaude: boolean
  readonly canRewind: boolean
}

export interface NoticeMenuTarget {
  readonly id: number
  readonly read: boolean
}

export interface MenuTarget {
  readonly file: FileTarget | null
  readonly ticket: TicketTarget | null
  readonly tab: TabTarget | null
  readonly message: MessageTarget | null
  readonly code: string | null // the text of a code block in the chat
  readonly notice: NoticeMenuTarget | null
  readonly editable: EditableTarget | null
  readonly selectedText: string
  readonly link: HTMLAnchorElement | null
  readonly imageSource: string | null
}

export type MenuItemId =
  | 'revealFile'
  | 'openFileInVsCode'
  | 'copyFilePath'
  | 'copyRelativePath'
  | 'closeTab'
  | 'closeOtherTabs'
  | 'revealTab'
  | 'openTabInVsCode'
  | 'openTicketOnJira'
  | 'copyTicketKey'
  | 'copyTicketLink'
  | 'openTicketInWorkspace'
  | 'markNoticeRead'
  | 'copyCode'
  | 'copyMessage'
  | 'copyMarkdown'
  | 'quoteMessage'
  | 'rewindHere'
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

function ticketOf(element: Element): TicketTarget | null {
  const holder = element.closest('[data-ticket-key]')
  const key = holder?.getAttribute('data-ticket-key') ?? ''
  if (holder === null || key === '') {
    return null
  }
  const url = holder.getAttribute('data-ticket-url') ?? ''
  return { key, url: url === '' ? null : url }
}

function tabOf(element: Element): TabTarget | null {
  const holder = element.closest('[data-tab-id]')
  const id = holder?.getAttribute('data-tab-id') ?? ''
  return holder instanceof HTMLElement && id !== '' ? { element: holder, id } : null
}

function messageOf(element: Element): MessageTarget | null {
  const holder = element.closest('[data-chat-message]')
  if (!(holder instanceof HTMLElement)) {
    return null
  }
  return {
    element: holder,
    markdown: holder.getAttribute('data-chat-message') ?? '',
    fromClaude: holder.getAttribute('data-chat-role') === 'assistant',
    canRewind: holder.getAttribute('data-chat-rewind') === 'true',
  }
}

function codeOf(element: Element): string | null {
  const block = element.closest('[data-chat-message] pre')
  return block === null ? null : block.textContent
}

function noticeOf(element: Element): NoticeMenuTarget | null {
  const holder = element.closest('[data-notice-id]')
  const id = Number(holder?.getAttribute('data-notice-id') ?? '')
  if (holder === null || !Number.isInteger(id)) {
    return null
  }
  return { id, read: holder.getAttribute('data-notice-read') === 'true' }
}

export function menuTargetOf(target: EventTarget | null): MenuTarget {
  const element = target instanceof Element ? target : null
  const editable = element === null ? null : editableOf(element)
  const anchor = element?.closest('a[href]') ?? null
  const image = element instanceof HTMLImageElement && element.src !== '' ? element.src : null
  return {
    file: element === null ? null : fileOf(element),
    ticket: element === null ? null : ticketOf(element),
    tab: element === null ? null : tabOf(element),
    message: element === null ? null : messageOf(element),
    code: element === null ? null : codeOf(element),
    notice: element === null ? null : noticeOf(element),
    editable,
    selectedText: selectedTextOf(editable),
    link: anchor instanceof HTMLAnchorElement ? anchor : null,
    imageSource: image,
  }
}

function ticketItems(target: MenuTarget): readonly MenuItemId[] {
  const { ticket } = target
  if (ticket === null) {
    return []
  }
  const items: MenuItemId[] = []
  if (ticket.url !== null) {
    items.push('openTicketOnJira')
  }
  items.push('copyTicketKey')
  if (ticket.url !== null) {
    items.push('copyTicketLink')
  }
  // A tab is that ticket's workspace already.
  if (target.tab === null) {
    items.push('openTicketInWorkspace')
  }
  return items
}

function messageItems(message: MessageTarget | null): readonly MenuItemId[] {
  if (message === null) {
    return []
  }
  const items: MenuItemId[] = ['copyMessage']
  if (message.fromClaude) {
    items.push('copyMarkdown')
  }
  items.push('quoteMessage')
  if (message.canRewind) {
    items.push('rewindHere')
  }
  return items
}

// Grouped: what was clicked (a file, a tab, a ticket, a message, a link), then editing, then the page.
// An empty group is left out.
export function menuItemsFor(target: MenuTarget): readonly (readonly MenuItemId[])[] {
  const file: readonly MenuItemId[] =
    target.file === null
      ? []
      : ['revealFile', 'openFileInVsCode', 'copyFilePath', 'copyRelativePath']
  const tab: readonly MenuItemId[] =
    target.tab === null ? [] : ['closeTab', 'closeOtherTabs', 'revealTab', 'openTabInVsCode']
  const notice: readonly MenuItemId[] =
    target.notice !== null && !target.notice.read ? ['markNoticeRead'] : []
  // Inside a code block its own copy comes first; the message items are a group below.
  const code: readonly MenuItemId[] = target.code === null ? [] : ['copyCode']
  const clicked: MenuItemId[] = []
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
  const groups: readonly (readonly MenuItemId[])[] = [
    file,
    tab,
    ticketItems(target),
    notice,
    code,
    target.code === null ? messageItems(target.message) : [],
    clicked,
    editing,
    ['refresh'],
  ]
  return groups.filter((group) => group.length !== 0)
}

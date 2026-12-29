import type { MessageKey } from '../i18n/messages.js'

export interface Shortcut {
  readonly keys: readonly string[] // alternatives, each shown as its own key cap: ['Alt+↑', 'Alt+↓']
  readonly label: MessageKey
}

export interface ShortcutGroup {
  readonly title: MessageKey
  readonly items: readonly Shortcut[]
}

// Every shortcut the app handles, read from the key handlers; keep in step when one is added.
export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    title: 'shortcuts.everywhere',
    items: [
      { keys: ['Alt+1 … Alt+5'], label: 'shortcuts.openAPage' },
      { keys: ['Alt+W'], label: 'shortcuts.nextWaitingSession' },
      { keys: ['Ctrl+K'], label: 'shortcuts.goToAnything' },
      { keys: ['F5', 'Ctrl+R'], label: 'shortcuts.reloadTheData' },
      { keys: ['Ctrl+F5'], label: 'shortcuts.reloadThePage' },
      { keys: ['Ctrl+click'], label: 'shortcuts.openALink' },
      { keys: ['?'], label: 'shortcuts.showThisList' },
    ],
  },
  {
    title: 'shortcuts.workspaceLeft',
    items: [
      { keys: ['Ctrl+F'], label: 'shortcuts.find' },
      { keys: ['Ctrl+A'], label: 'shortcuts.selectThePane' },
      { keys: ['Alt+↑', 'Alt+↓'], label: 'shortcuts.previousOrNextFile' },
      { keys: ['←', '→'], label: 'shortcuts.resizeThePanes' },
      { keys: ['Delete'], label: 'shortcuts.removeARecentFolder' },
    ],
  },
  {
    title: 'shortcuts.claudeChat',
    items: [
      { keys: ['Enter'], label: 'shortcuts.send' },
      { keys: ['Shift+Enter'], label: 'shortcuts.newLine' },
      { keys: ['↑', '↓'], label: 'shortcuts.earlierPrompts' },
      { keys: ['/', '@'], label: 'shortcuts.commandsAndFiles' },
      { keys: ['Esc'], label: 'shortcuts.stopClaude' },
      { keys: ['Ctrl+;', '/btw'], label: 'shortcuts.aside' },
      { keys: ['Ctrl+O'], label: 'shortcuts.chatDetail' },
    ],
  },
  {
    title: 'shortcuts.teamsMessage',
    items: [
      { keys: ['Enter'], label: 'shortcuts.sendAReply' },
      { keys: ['Ctrl+Enter'], label: 'shortcuts.sendAPostOrEdit' },
      { keys: ['Ctrl+B', 'Ctrl+I', 'Ctrl+U'], label: 'shortcuts.boldItalicUnderline' },
      { keys: ['Ctrl+K'], label: 'shortcuts.addALink' },
      { keys: ['Esc'], label: 'shortcuts.cancelTheEdit' },
    ],
  },
  {
    title: 'shortcuts.imageViewer',
    items: [
      { keys: ['←', '→'], label: 'shortcuts.previousOrNextImage' },
      { keys: ['+', '-'], label: 'shortcuts.zoom' },
      { keys: ['0'], label: 'shortcuts.fit' },
      { keys: ['Esc'], label: 'shortcuts.close' },
    ],
  },
]

const OPEN_EVENT = 'workmate:shortcuts'

// For a button elsewhere (the Guide) to open the list the host owns.
export function openShortcuts(): void {
  window.dispatchEvent(new Event(OPEN_EVENT))
}

export function onOpenShortcuts(listener: () => void): () => void {
  window.addEventListener(OPEN_EVENT, listener)
  return () => {
    window.removeEventListener(OPEN_EVENT, listener)
  }
}

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false
  }
  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  )
}

// Ctrl+K anywhere, unless a text editor already took it (the Teams composer adds a link with it).
export function isCommandPaletteKey(event: KeyboardEvent): boolean {
  return (
    (event.ctrlKey || event.metaKey) &&
    !event.altKey &&
    !event.shiftKey &&
    event.key.toLowerCase() === 'k' &&
    !event.defaultPrevented
  )
}

// A bare ? outside a text field; the Shift that types it is allowed.
export function isShortcutHelpKey(event: KeyboardEvent): boolean {
  return (
    event.key === '?' &&
    !event.ctrlKey &&
    !event.altKey &&
    !event.metaKey &&
    !isEditable(event.target)
  )
}

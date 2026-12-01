import { renderHook } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { pageForShortcut, usePageShortcuts } from './pageShortcuts.js'

afterEach(() => {
  window.location.hash = ''
})

function key(code: string, init: KeyboardEventInit = {}): KeyboardEvent {
  return new KeyboardEvent('keydown', { code, altKey: true, ...init })
}

it('Alt+1 to Alt+5 name the pages in sidebar order', () => {
  expect(pageForShortcut(key('Digit1'))).toBe('tickets')
  expect(pageForShortcut(key('Digit2'))).toBe('workspace')
  expect(pageForShortcut(key('Digit5'))).toBe('settings')
})

it('other keys, the numpad (Alt codes) and extra modifiers are not page shortcuts', () => {
  expect(pageForShortcut(key('Digit6'))).toBeNull()
  expect(pageForShortcut(key('Numpad1'))).toBeNull()
  expect(pageForShortcut(key('Digit1', { altKey: false }))).toBeNull()
  expect(pageForShortcut(key('Digit1', { ctrlKey: true }))).toBeNull()
  expect(pageForShortcut(key('Digit1', { shiftKey: true }))).toBeNull()
})

it('the hook switches the page on Alt+3', () => {
  renderHook(() => {
    usePageShortcuts()
  })
  window.dispatchEvent(key('Digit3'))
  expect(window.location.hash).toBe('#/timesheet')
})

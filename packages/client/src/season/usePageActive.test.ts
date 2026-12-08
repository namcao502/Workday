import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { usePageActive } from './usePageActive.js'

function setVisibility(state: DocumentVisibilityState): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  document.dispatchEvent(new Event('visibilitychange'))
}

afterEach(() => {
  setVisibility('visible')
})

it('is active while the page is visible and its window has focus', () => {
  const { result } = renderHook(() => usePageActive())
  expect(result.current).toBe(true)
  act(() => {
    window.dispatchEvent(new Event('blur'))
  })
  expect(result.current).toBe(false)
  act(() => {
    window.dispatchEvent(new Event('focus'))
  })
  expect(result.current).toBe(true)
})

it('is not active while the page is hidden (minimized, or the window is in the tray)', () => {
  const { result } = renderHook(() => usePageActive())
  act(() => {
    setVisibility('hidden')
  })
  expect(result.current).toBe(false)
  act(() => {
    setVisibility('visible')
  })
  expect(result.current).toBe(true)
})

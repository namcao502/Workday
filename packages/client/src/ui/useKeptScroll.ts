import { useLayoutEffect } from 'react'

const RESTORE_MS = 3000 // content still loading after this has changed; the saved place says nothing about it
const places = new Map<string, number>()

export function hasKeptScroll(key: string): boolean {
  return places.has(key)
}

// Remembers how far a pane was scrolled, by what it shows, and goes back there. The content may load after the pane
// shows: it is tried again as it grows, until the place is reached or the reader takes over.
export function useKeptScroll(
  pane: React.RefObject<HTMLElement | null>,
  key: string | undefined,
): void {
  useLayoutEffect(() => {
    const element = pane.current
    if (element === null || key === undefined) {
      return undefined
    }
    const target = places.get(key) ?? 0
    let restoring = target !== 0
    const observer =
      typeof ResizeObserver === 'undefined' || !restoring ? null : new ResizeObserver(restore)
    const timer = setTimeout(stop, RESTORE_MS)

    function stop(): void {
      restoring = false
      observer?.disconnect()
    }
    function restore(): void {
      if (restoring && element !== null) {
        element.scrollTop = target
        if (Math.abs(element.scrollTop - target) <= 1) {
          stop()
        }
      }
    }
    function onScroll(): void {
      if (!restoring && element !== null && key !== undefined) {
        places.set(key, element.scrollTop)
      }
    }
    element.scrollTop = target
    restore()
    if (element.firstElementChild !== null) {
      observer?.observe(element.firstElementChild)
    }
    element.addEventListener('scroll', onScroll)
    const taking = ['wheel', 'pointerdown', 'keydown'] as const
    taking.forEach((name) => {
      element.addEventListener(name, stop, { passive: true })
    })
    return () => {
      clearTimeout(timer)
      stop()
      element.removeEventListener('scroll', onScroll)
      taking.forEach((name) => {
        element.removeEventListener(name, stop)
      })
    }
  }, [pane, key])
}

import { useEffect } from 'react'
import { navigateTo, PAGE_IDS, type PageId } from './pages.js'

const DIGIT = /^Digit([1-9])$/

// Alt+1 to Alt+5 open the pages in sidebar order. The top-row digits only: Alt with the numpad types an
// Alt code on Windows.
export function pageForShortcut(event: KeyboardEvent): PageId | null {
  if (!event.altKey || event.ctrlKey || event.shiftKey || event.metaKey) {
    return null
  }
  const match = DIGIT.exec(event.code)
  if (match === null) {
    return null
  }
  return PAGE_IDS[Number(match[1]) - 1] ?? null
}

export function usePageShortcuts(): void {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      const page = pageForShortcut(event)
      if (page === null) {
        return
      }
      event.preventDefault()
      navigateTo(page)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [])
}

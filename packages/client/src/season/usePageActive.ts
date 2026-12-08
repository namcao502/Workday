import { useEffect, useState } from 'react'

// Whether anyone is looking at the page: visible (not minimized, not in the tray) and its window in use.
// The season's animations stop otherwise; drawn every frame, they cost CPU while nobody sees them.
// Starts from visibility alone: jsdom and some hosts report no focus before the first click.
export function usePageActive(): boolean {
  const [isActive, setIsActive] = useState(() => document.visibilityState === 'visible')
  useEffect(() => {
    const onFocus = (): void => {
      setIsActive(document.visibilityState === 'visible')
    }
    const onBlur = (): void => {
      setIsActive(false)
    }
    window.addEventListener('focus', onFocus)
    window.addEventListener('blur', onBlur)
    document.addEventListener('visibilitychange', onFocus)
    return () => {
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('blur', onBlur)
      document.removeEventListener('visibilitychange', onFocus)
    }
  }, [])
  return isActive
}

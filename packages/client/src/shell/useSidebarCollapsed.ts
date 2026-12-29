import { useState } from 'react'

export const SIDEBAR_STORAGE_KEY = 'workmate.sidebarCollapsed'

function readCollapsed(): boolean {
  return localStorage.getItem(SIDEBAR_STORAGE_KEY) !== '0'
}

// The WPF app persists this as AppSettings.SidebarCollapsed; here it is a per-browser setting, icons
// until the user opens it. Below 1280px the menu button opens it for now, leaving the saved choice alone.
export function useSidebarCollapsed(compact: boolean): readonly [boolean, () => void] {
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const [compactOpen, setCompactOpen] = useState(false)
  if (compact) {
    return [
      !compactOpen,
      () => {
        setCompactOpen(!compactOpen)
      },
    ]
  }
  const toggle = (): void => {
    const next = !collapsed
    localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0')
    setCollapsed(next)
  }
  return [collapsed, toggle]
}

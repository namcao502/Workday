import { useState } from 'react'

const STORAGE_KEY = 'workmate.diff.changesOnly'

// Whether a diff shows the whole file or only its changes: one choice for every file, kept on this device.
export function useChangesOnly(): readonly [boolean, (changesOnly: boolean) => void] {
  const [changesOnly, setChangesOnly] = useState(() => localStorage.getItem(STORAGE_KEY) === 'true')
  return [
    changesOnly,
    (next) => {
      if (next) {
        localStorage.setItem(STORAGE_KEY, 'true')
      } else {
        localStorage.removeItem(STORAGE_KEY)
      }
      setChangesOnly(next)
    },
  ]
}

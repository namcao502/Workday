import { useEffect, useState } from 'react'
import { currentHash, replaceHash } from '../shell/appHash.js'
import { autopilotFromHash } from '../shell/pages.js'
import { AutopilotDialog } from './AutopilotDialog.js'

const OPEN_EVENT = 'workmate:autopilot'

// Opens the agent's requests and log over the current page.
export function openAutopilot(): void {
  window.dispatchEvent(new Event(OPEN_EVENT))
}

// Mounted once in the shell. A phone's notification opens "#/tickets?agent=1"; the query goes so a reload
// does not reopen it.
export function AutopilotHost(): React.JSX.Element | null {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    function show(): void {
      setOpen(true)
    }
    function showFromHash(): void {
      if (autopilotFromHash(currentHash())) {
        replaceHash(currentHash().split('?')[0] ?? '')
        setOpen(true)
      }
    }
    showFromHash()
    window.addEventListener(OPEN_EVENT, show)
    window.addEventListener('hashchange', showFromHash)
    return () => {
      window.removeEventListener(OPEN_EVENT, show)
      window.removeEventListener('hashchange', showFromHash)
    }
  }, [])

  return open ? (
    <AutopilotDialog
      onClose={() => {
        setOpen(false)
      }}
    />
  ) : null
}

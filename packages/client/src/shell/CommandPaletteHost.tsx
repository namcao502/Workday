import { lazy, Suspense, useEffect, useState } from 'react'
import { isCommandPaletteKey } from './shortcuts.js'

// Loaded on the first Ctrl+K: the palette reads the Settings entries, which must not join the first load.
const CommandPalette = lazy(async () => ({
  default: (await import('./CommandPalette.js')).CommandPalette,
}))

export function CommandPaletteHost(): React.JSX.Element | null {
  const [open, setOpen] = useState(false)
  const [used, setUsed] = useState(false) // stays mounted once used, so a pending open-ticket dialog survives a close

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (isCommandPaletteKey(event)) {
        event.preventDefault()
        setUsed(true)
        setOpen(true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  if (!used) {
    return null
  }
  return (
    <Suspense fallback={null}>
      <CommandPalette
        open={open}
        onClose={() => {
          setOpen(false)
        }}
      />
    </Suspense>
  )
}

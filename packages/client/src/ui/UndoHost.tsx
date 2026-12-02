import { Button, Card, CloseButton } from '@heroui/react'
import { useEffect, useState } from 'react'
import { t } from '../i18n.js'
import { useNarrow } from '../shell/useNarrow.js'
import { clearUndo, UNDO_MS, useUndoOffer } from './undo.js'

// Bottom center, above the phone tab bar; the notice toasts keep the top right.
const PLACE = 'bottom-6'
const PLACE_ABOVE_TAB_BAR = 'bottom-[calc(5.5rem+env(safe-area-inset-bottom))]'

export function UndoHost(): React.JSX.Element | null {
  const offer = useUndoOffer()
  const narrow = useNarrow()
  const [held, setHeld] = useState(false) // pointer or focus on the toast: it waits
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const id = offer?.id ?? null

  useEffect(() => {
    setFailed(false)
    setBusy(false)
  }, [id])

  useEffect(() => {
    if (id === null || held) {
      return undefined
    }
    const timer = setTimeout(() => {
      clearUndo(id)
    }, UNDO_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [id, held])

  if (offer === null) {
    return null
  }

  const runUndo = async (): Promise<void> => {
    setBusy(true)
    try {
      await offer.undo()
      clearUndo(offer.id)
    } catch {
      // The toast stays and says so; the action's own error text stays where it showed.
      setFailed(true)
      setBusy(false)
    }
  }

  return (
    <div
      role="status"
      className={`fixed left-1/2 z-30 -translate-x-1/2 ${narrow ? PLACE_ABOVE_TAB_BAR : PLACE}`}
      onMouseEnter={() => {
        setHeld(true)
      }}
      onMouseLeave={() => {
        setHeld(false)
      }}
      onFocus={() => {
        setHeld(true)
      }}
      onBlur={() => {
        setHeld(false)
      }}
    >
      <Card className="app-toast max-w-[92vw] flex-row items-center gap-2 bg-overlay py-1.5 pl-4 pr-1.5 shadow-overlay">
        <span className="min-w-0 truncate text-sm">
          {failed ? t('ui.couldNotUndo') : offer.message}
        </span>
        <Button
          size="sm"
          variant="secondary"
          isDisabled={busy}
          onPress={() => {
            void runUndo()
          }}
        >
          {t('ui.undo')}
        </Button>
        <CloseButton
          aria-label={t('ui.close')}
          onPress={() => {
            clearUndo(offer.id)
          }}
        />
      </Card>
    </div>
  )
}

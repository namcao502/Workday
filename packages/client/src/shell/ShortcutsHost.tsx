import { Modal } from '@heroui/react'
import { useEffect, useState } from 'react'
import { t } from '../i18n.js'
import { isShortcutHelpKey, onOpenShortcuts, SHORTCUT_GROUPS } from './shortcuts.js'

function KeyCap({ text }: { readonly text: string }): React.JSX.Element {
  return (
    <kbd className="rounded-md border border-border bg-surface-secondary px-1.5 py-0.5 font-sans text-xs">
      {text}
    </kbd>
  )
}

// The ? key, or openShortcuts() from a button, shows every shortcut the app handles.
export function ShortcutsHost(): React.JSX.Element | null {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (isShortcutHelpKey(event)) {
        event.preventDefault()
        setOpen(true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    const stopListening = onOpenShortcuts(() => {
      setOpen(true)
    })
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      stopListening()
    }
  }, [])

  if (!open) {
    return null
  }
  const title = t('shortcuts.keyboardShortcuts')
  return (
    <Modal.Backdrop
      isOpen
      onOpenChange={(isOpen) => {
        if (!isOpen) {
          setOpen(false)
        }
      }}
    >
      <Modal.Container>
        <Modal.Dialog aria-label={title} className="sm:max-w-3xl">
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>{title}</Modal.Heading>
          </Modal.Header>
          <Modal.Body className="grid max-h-[70vh] gap-x-8 gap-y-5 overflow-y-auto sm:grid-cols-2">
            {SHORTCUT_GROUPS.map((group) => (
              <section key={group.title} className="flex flex-col gap-2">
                <h3 className="heading-sub m-0">{t(group.title)}</h3>
                <dl className="m-0 flex flex-col gap-1.5">
                  {group.items.map((item) => (
                    <div key={item.label} className="flex items-start justify-between gap-3">
                      <dt className="text-sm">{t(item.label)}</dt>
                      <dd className="m-0 flex shrink-0 flex-wrap justify-end gap-1">
                        {item.keys.map((key) => (
                          <KeyCap key={key} text={key} />
                        ))}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </Modal.Body>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  )
}

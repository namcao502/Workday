import { ChevronsExpandUpRight } from '@gravity-ui/icons'
import { Button, Modal } from '@heroui/react'
import { useState } from 'react'
import { t } from '../i18n.js'
import { CopyButton } from './CopyButton.js'

interface CopyBlockProps {
  readonly text: string
  readonly children: React.ReactNode
  // A code block: a button shows it in a wide dialog, for lines a half-width pane cuts. A quote wraps instead.
  readonly fullSize?: boolean
}

// Its own ground, since it lies over the text.
const BUTTON_REVEAL =
  'bg-surface shadow-surface opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100'

// A block of code or quoted text with a copy button in its corner, shown on hover or focus. The button sticks to
// the top of the scrolled view, so a long block can be copied without scrolling back to its start; the layer
// over the block lets it stop at the block's end, and lets the clicks through to the text.
export function CopyBlock({ text, children, fullSize = false }: CopyBlockProps): React.JSX.Element {
  const [open, setOpen] = useState(false)
  return (
    <div className="group relative">
      {children}
      <div className="pointer-events-none absolute inset-0 flex flex-col items-end p-1">
        <div className="pointer-events-auto sticky top-1 flex gap-1">
          {fullSize ? (
            <Button
              isIconOnly
              size="sm"
              variant="secondary"
              className={BUTTON_REVEAL}
              aria-label={t('ui.showFullSize')}
              onPress={() => {
                setOpen(true)
              }}
            >
              <ChevronsExpandUpRight />
            </Button>
          ) : null}
          <CopyButton text={text} className={BUTTON_REVEAL} />
        </div>
      </div>
      {open ? (
        <Modal.Backdrop isOpen onOpenChange={setOpen}>
          <Modal.Container size="cover">
            <Modal.Dialog aria-label={t('ui.showFullSize')}>
              <Modal.CloseTrigger />
              <Modal.Body className="markdown-view overflow-auto">{children}</Modal.Body>
            </Modal.Dialog>
          </Modal.Container>
        </Modal.Backdrop>
      ) : null}
    </div>
  )
}

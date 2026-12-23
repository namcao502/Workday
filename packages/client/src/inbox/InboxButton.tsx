import { CircleQuestion } from '@gravity-ui/icons'
import { Badge, Button } from '@heroui/react'
import { useState } from 'react'
import { t } from '../i18n.js'
import { Tip } from '../ui/Tip.js'
import { InboxDialog } from './InboxDialog.js'
import { useWaiting } from './useWaiting.js'

// Next to the bell, only while something waits for an answer. The dialog stays when the last one is answered.
export function InboxButton(): React.JSX.Element | null {
  const waiting = useWaiting()
  const [open, setOpen] = useState(false)
  return (
    <>
      {waiting.count === 0 ? null : (
        <Tip content={t('inbox.title')}>
          <Badge.Anchor>
            <Button
              isIconOnly
              variant="secondary"
              aria-label={t('inbox.button', { count: String(waiting.count) })}
              onPress={() => {
                setOpen(true)
              }}
            >
              <CircleQuestion width={20} height={20} aria-hidden="true" />
            </Button>
            <Badge color="warning" size="sm" placement="top-right">
              {waiting.count}
            </Badge>
          </Badge.Anchor>
        </Tip>
      )}
      {open ? (
        <InboxDialog
          waiting={waiting}
          onClose={() => {
            setOpen(false)
          }}
        />
      ) : null}
    </>
  )
}

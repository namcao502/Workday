import { AlertDialog, Button } from '@heroui/react'
import { t } from '../i18n.js'

interface ConfirmDialogProps {
  readonly message: string
  readonly confirmLabel: string
  // danger for what is hard to undo (delete, stop, revoke); primary for a confirm that only guards a step.
  readonly tone?: 'danger' | 'primary'
  readonly onConfirm: () => void
  readonly onCancel: () => void
}

export function ConfirmDialog({
  message,
  confirmLabel,
  tone = 'danger',
  onConfirm,
  onCancel,
}: ConfirmDialogProps): React.JSX.Element {
  return (
    <AlertDialog.Backdrop
      isOpen
      isKeyboardDismissDisabled={false}
      onOpenChange={(open) => {
        if (!open) {
          onCancel()
        }
      }}
    >
      <AlertDialog.Container>
        {/* role "dialog" keeps the queries the pages' tests already use */}
        <AlertDialog.Dialog role="dialog" aria-label={confirmLabel}>
          <AlertDialog.Body>
            <p>{message}</p>
          </AlertDialog.Body>
          <AlertDialog.Footer>
            <Button variant="secondary" onPress={onCancel}>
              {t('ui.cancel')}
            </Button>
            <Button variant={tone} onPress={onConfirm}>
              {confirmLabel}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  )
}

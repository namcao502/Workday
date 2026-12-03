import { AlertDialog, Button } from '@heroui/react'
import { t } from '../i18n.js'

interface ConfirmDialogProps {
  readonly message: string
  readonly confirmLabel: string
  // danger for what is hard to undo (delete, stop, revoke); primary for a confirm that only guards a step.
  readonly tone?: 'danger' | 'primary'
  readonly onConfirm: () => void
  readonly onCancel: () => void
  readonly isConfirmDisabled?: boolean
  readonly children?: React.ReactNode // extra fields under the message
}

export function ConfirmDialog({
  message,
  confirmLabel,
  tone = 'danger',
  onConfirm,
  onCancel,
  isConfirmDisabled = false,
  children,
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
            {children}
          </AlertDialog.Body>
          <AlertDialog.Footer>
            <Button variant="secondary" onPress={onCancel}>
              {t('ui.cancel')}
            </Button>
            <Button variant={tone} isDisabled={isConfirmDisabled} onPress={onConfirm}>
              {confirmLabel}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  )
}

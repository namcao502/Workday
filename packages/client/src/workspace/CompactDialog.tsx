import { Label, TextArea, TextField } from '@heroui/react'
import { useState } from 'react'
import { t } from '../i18n.js'
import { ConfirmDialog } from '../ui/ConfirmDialog.js'

export const LONG_CHAT_TOKENS = 300_000 // answers start to get worse around here, well before Claude compacts by itself

interface CompactDialogProps {
  readonly onCompact: (command: string) => void
  readonly onCancel: () => void
}

// Compact with what the summary must keep: /compact takes it as its argument.
export function CompactDialog({ onCompact, onCancel }: CompactDialogProps): React.JSX.Element {
  const [keep, setKeep] = useState('')
  return (
    <ConfirmDialog
      message={t('workspace.compactQuestion')}
      confirmLabel={t('workspace.compactChat')}
      tone="primary"
      onConfirm={() => {
        onCompact(`/compact ${keep.replace(/\s+/g, ' ')}`.trim())
      }}
      onCancel={onCancel}
    >
      <TextField className="mt-3 flex flex-col gap-1" value={keep} onChange={setKeep}>
        <Label>{t('workspace.compactKeep')}</Label>
        <TextArea rows={3} placeholder={t('workspace.compactKeepExample')} />
      </TextField>
    </ConfirmDialog>
  )
}

import { Button } from '@heroui/react'
import type { AgentRewind } from '@workmate/core'
import { t } from '../i18n.js'

export interface RewindState {
  readonly uuid: string
  readonly preview: AgentRewind | null
  readonly failed: boolean
  readonly busy: boolean
}

interface RewindCardProps {
  readonly rewind: RewindState
  readonly onFilesOnly: () => void
  readonly onAskAgain: () => void
  readonly onCancel: () => void
}

function filesText({ preview, failed }: RewindState): string {
  if (failed) {
    return t('workspace.couldNotRewindTheFiles')
  }
  if (preview === null) {
    return t('workspace.checkingWhatWouldChange')
  }
  if (!preview.canRewind) {
    return t('workspace.cannotRewindToThisMessage', {
      reason: preview.error ?? t('workspace.unknownReason'),
    })
  }
  return preview.files === 0
    ? t('workspace.noFilesChangedSince')
    : t('workspace.putFileSBackToHow', {
        files: String(preview.files),
        insertions: String(preview.insertions),
        deletions: String(preview.deletions),
      })
}

// Going back to a prompt: only its files, or the chat too, with the prompt back in the box to edit.
export function RewindCard({
  rewind,
  onFilesOnly,
  onAskAgain,
  onCancel,
}: RewindCardProps): React.JSX.Element {
  const { preview, failed, busy } = rewind
  const hasFiles = preview !== null && preview.canRewind && preview.files !== 0
  return (
    <div
      className="mx-2 flex flex-wrap items-center gap-2 rounded-2xl bg-warning-soft px-3 py-2 text-sm"
      role="alertdialog"
      aria-label={t('workspace.goBackToHere')}
    >
      <div className="flex min-w-60 flex-1 flex-col">
        <span>{filesText(rewind)}</span>
        {preview === null || failed ? null : (
          <span className="text-xs text-muted">{t('workspace.askAgainDropsTheChat')}</span>
        )}
      </div>
      {preview === null || failed ? null : (
        <>
          <Button size="sm" variant="primary" isDisabled={busy} onPress={onAskAgain}>
            {t('workspace.askAgain')}
          </Button>
          {hasFiles ? (
            <Button size="sm" variant="secondary" isDisabled={busy} onPress={onFilesOnly}>
              {t('workspace.filesOnly')}
            </Button>
          ) : null}
        </>
      )}
      <Button size="sm" variant="secondary" isDisabled={busy} onPress={onCancel}>
        {failed ? t('workspace.close') : t('workspace.cancel')}
      </Button>
    </div>
  )
}

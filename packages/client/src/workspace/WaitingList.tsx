import { ArrowUp, Clock, Pencil, TrashBin } from '@gravity-ui/icons'
import { Button } from '@heroui/react'
import type { WaitingPrompt } from '@workmate/core'
import { t } from '../i18n.js'
import { Tip } from '../ui/Tip.js'

export type WaitingAction = 'now' | 'hold' | 'edit' | 'remove'

interface WaitingListProps {
  readonly waiting: readonly WaitingPrompt[]
  readonly busy: boolean
  readonly onAction: (prompt: WaitingPrompt, action: WaitingAction) => void
}

function actionsOf(prompt: WaitingPrompt): readonly {
  readonly action: WaitingAction
  readonly label: string
  readonly icon: React.JSX.Element
}[] {
  const size = { width: 14, height: 14, 'aria-hidden': true } as const
  return [
    { action: 'now', label: t('workspace.sendNow'), icon: <ArrowUp {...size} /> },
    ...(prompt.held
      ? []
      : [
          {
            action: 'hold',
            label: t('workspace.sendAfterTurn'),
            icon: <Clock {...size} />,
          } as const,
        ]),
    { action: 'edit', label: t('workspace.editWaiting'), icon: <Pencil {...size} /> },
    { action: 'remove', label: t('workspace.removeWaiting'), icon: <TrashBin {...size} /> },
  ]
}

// The prompts Claude has not read yet, each of which can still be changed.
export function WaitingList({
  waiting,
  busy,
  onAction,
}: WaitingListProps): React.JSX.Element | null {
  if (waiting.length === 0) {
    return null
  }
  return (
    <ul
      aria-label={t('workspace.waitingMessages')}
      className="mx-2 flex max-h-48 shrink-0 flex-col gap-1 overflow-auto"
    >
      {waiting.map((prompt) => (
        <li
          key={prompt.id}
          className="flex items-center gap-1 rounded-lg border border-separator bg-surface px-2 py-1"
        >
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="line-clamp-2 text-sm wrap-anywhere">
              {prompt.text === '' ? t('workspace.pastedImage') : prompt.text}
            </span>
            <span className="truncate text-xs text-muted">
              {prompt.held ? t('workspace.waitsForTurnEnd') : t('workspace.waitsForNextStep')}
              {prompt.images === 0
                ? ''
                : ` - ${t('workspace.imageCount', { count: String(prompt.images) })}`}
            </span>
          </div>
          {actionsOf(prompt).map(({ action, label, icon }) => (
            <Tip key={action} className="shrink-0" content={label}>
              <Button
                isIconOnly
                size="sm"
                variant="ghost"
                className="size-7 min-w-0 pointer-coarse:size-10"
                aria-label={label}
                isDisabled={busy}
                onPress={() => {
                  onAction(prompt, action)
                }}
              >
                {icon}
              </Button>
            </Tip>
          ))}
        </li>
      ))}
    </ul>
  )
}

import { guardHtmlLinks } from '../../ui/ctrlLink.js'
import { Button } from '@heroui/react'
import { t } from '../../i18n.js'
import { renderTeamsHtml } from './teamsContent.js'

interface TeamsReplyCardProps {
  readonly title: string
  readonly html: string
  readonly locked: boolean
  readonly testId: string
  readonly onUse: () => void
  readonly onDone?: { readonly label: string; readonly run: () => void }
}

// A message Workday prepared (a fixed QC bug, a review reminder): loaded into the composer on demand, never sent here.
export function TeamsReplyCard({
  title,
  html,
  locked,
  testId,
  onUse,
  onDone,
}: TeamsReplyCardProps): React.JSX.Element {
  return (
    <div
      className="flex flex-col gap-1.5 rounded-2xl bg-surface p-3 shadow-surface"
      data-testid={testId}
    >
      <span className="text-sm font-medium">{title}</span>
      <div
        className="teams-content max-h-32 overflow-y-auto text-sm"
        onClick={guardHtmlLinks}
        dangerouslySetInnerHTML={{ __html: renderTeamsHtml(html, false) }}
      />
      <div className="flex gap-1.5">
        <Button variant="secondary" size="sm" isDisabled={locked} onPress={onUse}>
          {t('teams.useReply')}
        </Button>
        {onDone === undefined ? null : (
          <Button variant="ghost" size="sm" onPress={onDone.run}>
            {onDone.label}
          </Button>
        )}
      </div>
    </div>
  )
}

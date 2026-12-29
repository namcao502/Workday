import { guardHtmlLinks } from '../../ui/ctrlLink.js'
import { Button } from '@heroui/react'
import { ChevronRight } from '@gravity-ui/icons'
import { useState } from 'react'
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

// A message Workmate prepared (a fixed QC bug, a review reminder): loaded into the composer on demand, never sent here.
// Folded to its first line, so the thread keeps the height; the title opens it.
export function TeamsReplyCard({
  title,
  html,
  locked,
  testId,
  onUse,
  onDone,
}: TeamsReplyCardProps): React.JSX.Element {
  const [open, setOpen] = useState(false)
  return (
    <div
      className="flex shrink-0 flex-col gap-1 rounded-2xl bg-surface px-3 py-2 shadow-surface"
      data-testid={testId}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          aria-expanded={open}
          className="press-flat flex flex-[1_0_auto] cursor-pointer items-center gap-1 text-left text-sm font-medium pointer-coarse:min-h-10"
          onClick={() => {
            setOpen(!open)
          }}
        >
          <ChevronRight
            width={14}
            height={14}
            aria-hidden="true"
            className={`flex-none text-muted transition-transform motion-reduce:transition-none ${open ? 'rotate-90' : ''}`}
          />
          {title}
        </button>
        <Button variant="secondary" size="sm" isDisabled={locked} onPress={onUse}>
          {t('teams.useReply')}
        </Button>
        {onDone === undefined ? null : (
          <Button variant="ghost" size="sm" onPress={onDone.run}>
            {onDone.label}
          </Button>
        )}
      </div>
      <div
        className={`teams-content text-sm ${open ? 'max-h-32 overflow-y-auto' : 'line-clamp-1 text-muted'}`}
        onClick={guardHtmlLinks}
        dangerouslySetInnerHTML={{ __html: renderTeamsHtml(html, false) }}
      />
    </div>
  )
}

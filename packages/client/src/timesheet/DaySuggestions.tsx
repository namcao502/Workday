import { Button, Chip } from '@heroui/react'
import type { DaySuggestion } from '@workmate/core'
import { t } from '../i18n.js'
import { formatMinutes } from './timesheetText.js'

interface DaySuggestionsProps {
  readonly suggestions: readonly DaySuggestion[]
  readonly emptyNote: boolean // say that nothing was found, for a day still to be logged
  readonly busy: boolean
  readonly onAdd: (tickets: readonly string[], minutes: readonly number[] | null) => void
}

// What the day shows of the ticket: "3 commits - Claude".
function workOf(item: DaySuggestion): string {
  const parts: string[] = []
  if (item.commits !== 0) {
    parts.push(
      item.commits === 1
        ? t('timesheet.n1Commit')
        : t('timesheet.commits', { commits: String(item.commits) }),
    )
  }
  if (item.claude) {
    parts.push('Claude')
  }
  return parts.join(' - ')
}

// The ticket's share of the 8h day, worded as a proposal: a bare "8h" after "Claude" read as Claude's time.
function shareOf(item: DaySuggestion): string {
  return item.shareMinutes === null
    ? ''
    : t('timesheet.suggestsHours', { hours: formatMinutes(item.shareMinutes) })
}

// Tickets the day's git log and Claude sessions show work on; one press queues it, so nothing is typed.
export function DaySuggestions({
  suggestions,
  emptyNote,
  busy,
  onAdd,
}: DaySuggestionsProps): React.JSX.Element {
  if (suggestions.length === 0) {
    return emptyNote ? <p className="text-xs text-muted">{t('timesheet.noWorkFound')}</p> : <></>
  }
  const shares = suggestions.map((item) => item.shareMinutes)
  const allShares = shares.every((share) => share !== null) ? (shares as readonly number[]) : null
  return (
    <section
      className="flex min-w-0 flex-wrap items-center gap-2"
      aria-label={t('timesheet.workedOnToday')}
    >
      <span className="text-xs font-semibold tracking-wide text-muted">
        {t('timesheet.workedOn')}
      </span>
      {suggestions.map((item) => (
        <Button
          key={item.ticketKey}
          size="sm"
          variant="secondary"
          className="h-auto min-w-0 max-w-full flex-wrap justify-start py-1"
          isDisabled={busy}
          aria-label={`${item.ticketKey} ${[workOf(item), shareOf(item)].filter((part) => part !== '').join(' - ')}`}
          onPress={() => {
            onAdd([item.ticketKey], null)
          }}
        >
          <span className="font-semibold">{item.ticketKey}</span>
          {/* The hours are what a press adds, so they stay whole; the work seen gives way in a narrow column. */}
          {shareOf(item) === '' ? null : (
            <Chip size="sm" variant="soft" className="shrink-0">
              {shareOf(item)}
            </Chip>
          )}
          {workOf(item) === '' ? null : (
            <span className="min-w-0 max-w-full truncate text-xs text-muted">{workOf(item)}</span>
          )}
        </Button>
      ))}
      {suggestions.length > 1 ? (
        <Button
          size="sm"
          variant="ghost"
          isDisabled={busy}
          onPress={() => {
            onAdd(
              suggestions.map((item) => item.ticketKey),
              allShares,
            )
          }}
        >
          {t('timesheet.queueAll')}
        </Button>
      ) : null}
    </section>
  )
}

import { Button, Chip } from '@heroui/react'
import type { DaySuggestion } from '@workday/core'
import { t } from '../i18n.js'
import { formatMinutes } from './timesheetText.js'

interface DaySuggestionsProps {
  readonly suggestions: readonly DaySuggestion[]
  readonly emptyNote: boolean // say that nothing was found, for a day still to be logged
  readonly busy: boolean
  readonly onAdd: (tickets: readonly string[], minutes: readonly number[] | null) => void
}

function detailOf(item: DaySuggestion): string {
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
  // The ticket's share of the 8h day, worded as a proposal: a bare "8h" after "Claude" read as Claude's time.
  if (item.shareMinutes !== null) {
    parts.push(t('timesheet.suggestsHours', { hours: formatMinutes(item.shareMinutes) }))
  }
  return parts.join(' - ')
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
          aria-label={`${item.ticketKey} ${detailOf(item)}`}
          onPress={() => {
            onAdd([item.ticketKey], null)
          }}
        >
          <span className="font-semibold">{item.ticketKey}</span>
          {/* A day's column can be narrower than the detail: it ends in "...", the label keeps it whole. */}
          <Chip size="sm" variant="soft" className="min-w-0 max-w-full truncate">
            {detailOf(item)}
          </Chip>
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

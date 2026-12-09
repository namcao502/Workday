import { ChevronDown, ChevronUp } from '@gravity-ui/icons'
import { Button } from '@heroui/react'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import type { BoardRow, StatusFlow } from '@workday/core'
import { getBoard, queryKeys } from '../api/client.js'
import { useAccess } from '../api/useMe.js'
import { openInVsCode } from '../api/workspaceApi.js'
import { useRepoLabels, useWork } from '../api/useWork.js'
import { KeyPill } from '../board/KeyPill.js'
import { dueUrgencyOf, etaUrgencyOf } from '../board/boardView.js'
import { urgencyColor } from '../board/DueDate.js'
import { PrPills } from '../board/PrPills.js'
import { statusColor, useStatusFlow } from '../board/StatusText.js'
import { useReadyToTest } from '../board/useReadyToTest.js'
import { formatDateOnly, getLanguage, t } from '../i18n.js'
import { useNarrow } from '../shell/useNarrow.js'
import { Tip } from '../ui/Tip.js'

const SECONDS_PER_HOUR = 3600

export interface TicketFact {
  readonly label: string | null // muted, so the value stands out; null for the status
  readonly value: string
  readonly className: string // the value's color, which tells the state at a glance
}

// "Due Nov 13", "ETA Nov 13", "Logged 2.5h": a lone date could be either, so each names its column (WPF HeaderFacts).
export function ticketFacts(row: BoardRow, flow?: StatusFlow): readonly TicketFact[] {
  const language = getLanguage()
  const { ticket } = row
  const facts: TicketFact[] = []
  if (ticket.status !== null) {
    facts.push({
      label: null,
      value: ticket.status,
      className: `font-medium ${statusColor(ticket.status, ticket.statusCategory, flow)}`,
    })
  }
  if (ticket.dueDate !== null) {
    facts.push({
      label: t('workspace.due'),
      value: formatDateOnly(ticket.dueDate, language),
      className: `font-medium ${urgencyColor(dueUrgencyOf(row))}`,
    })
  }
  if (ticket.eta !== null) {
    facts.push({
      label: 'ETA',
      value: formatDateOnly(ticket.eta, language),
      className: `font-medium ${urgencyColor(etaUrgencyOf(row))}`,
    })
  }
  if (ticket.timeSpentSeconds !== null && ticket.timeSpentSeconds !== 0) {
    const hours = Math.round((ticket.timeSpentSeconds / SECONDS_PER_HOUR) * 10) / 10
    facts.push({
      label: t('workspace.logged'),
      value: `${String(hours)}h`,
      className: 'font-medium text-foreground',
    })
  }
  return facts
}

// The row under the header of a ticket tab: key, summary, facts, PR pills and the ticket's buttons.
export function TicketInfoBar({ ticketKey }: { readonly ticketKey: string }): React.JSX.Element {
  const board = useQuery({ queryKey: queryKeys.board, queryFn: getBoard })
  const work = useWork().data
  const repoLabels = useRepoLabels()
  const readyToTest = useReadyToTest()
  // VS Code opens on the PC, so a phone gets no button for it.
  const remote = useAccess().mode === 'remote'
  const statusFlow = useStatusFlow()
  const row = board.data?.rows.find((candidate) => candidate.ticket.key === ticketKey)
  const steps = work?.readyToTest[ticketKey]
  const facts = row === undefined ? [] : ticketFacts(row, statusFlow)
  // A phone keeps the chat high: only the key and status until the bar is opened.
  const narrow = useNarrow()
  const [open, setOpen] = useState(false)
  const folded = narrow && !open
  const shownFacts = folded ? facts.slice(0, 1) : facts
  return (
    <div
      className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-surface px-3 py-2 shadow-surface"
      data-testid="ticket-info"
    >
      {row === undefined ? (
        <span className="text-sm font-medium">{ticketKey}</span>
      ) : (
        <KeyPill ticketKey={ticketKey} url={row.url} />
      )}
      {row === undefined || folded ? null : (
        // Two lines before the cut: the facts and buttons beside it would otherwise leave a stub.
        <Tip
          className="min-w-48 flex-1 line-clamp-2 text-base"
          content={row.ticket.summary}
          whenTruncated
        >
          {row.ticket.summary}
        </Tip>
      )}
      {shownFacts.length === 0 ? null : (
        <span className="text-sm text-muted">
          {shownFacts.map((fact, index) => (
            <span key={fact.label ?? fact.value}>
              {index === 0 ? null : ' · '}
              {fact.label === null ? null : `${fact.label} `}
              <span className={fact.className}>{fact.value}</span>
            </span>
          ))}
        </span>
      )}
      {narrow ? (
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          className="ml-auto"
          aria-label={open ? t('workspace.hideTicketDetails') : t('workspace.showTicketDetails')}
          aria-expanded={open}
          onPress={() => {
            setOpen(!open)
          }}
        >
          {open ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
        </Button>
      ) : null}
      {folded ? null : <PrPills prs={work?.prs[ticketKey] ?? []} repoLabels={repoLabels} />}
      <span className={`ml-auto flex items-center gap-1${folded ? ' hidden' : ''}`}>
        {steps === undefined ? null : (
          <Button
            size="sm"
            variant="secondary"
            onPress={() => {
              readyToTest.ask(ticketKey, steps)
            }}
          >
            Ready to Test
          </Button>
        )}
        {remote ? null : (
          <Button
            size="sm"
            variant="secondary"
            onPress={() => {
              void openInVsCode(ticketKey)
            }}
          >
            VS Code
          </Button>
        )}
      </span>
      {readyToTest.dialog}
      {readyToTest.message === null ? null : (
        <p className="w-full text-sm text-muted" role="status">
          {readyToTest.message}
        </p>
      )}
    </div>
  )
}

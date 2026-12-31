import { CircleInfo } from '@gravity-ui/icons'
import { Button } from '@heroui/react'
import { useQuery } from '@tanstack/react-query'
import type { BoardRow, StatusFlow } from '@workmate/core'
import { getBoard, queryKeys } from '../api/client.js'
import { useRepoLabels, useWork } from '../api/useWork.js'
import { KeyPill } from '../board/KeyPill.js'
import { ParentLink } from '../board/ParentLink.js'
import { dueUrgencyOf, etaUrgencyOf } from '../board/boardView.js'
import { urgencyColor } from '../board/DueDate.js'
import { PrPills } from '../board/PrPills.js'
import { statusColor, useStatusFlow } from '../board/StatusText.js'
import { useReadyToTest } from '../board/useReadyToTest.js'
import { formatDateOnly, getLanguage, t } from '../i18n.js'
import { Tip } from '../ui/Tip.js'
import { TicketDelivery } from './TicketDelivery.js'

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

// A ticket tab's key, summary, facts, PR pills and buttons: in the top bar, or a card of its own where that is narrow.
// A phone shows it only on request (TicketInfoToggle), so the chat keeps the height.
export function TicketInfoBar({
  ticketKey,
  inTopBar = false,
}: {
  readonly ticketKey: string
  readonly inTopBar?: boolean
}): React.JSX.Element {
  const board = useQuery({ queryKey: queryKeys.board, queryFn: getBoard })
  const work = useWork().data
  const repoLabels = useRepoLabels()
  const readyToTest = useReadyToTest()
  const statusFlow = useStatusFlow()
  const row = board.data?.rows.find((candidate) => candidate.ticket.key === ticketKey)
  const steps = work?.readyToTest[ticketKey]
  const prs = work?.prs[ticketKey] ?? []
  const facts = row === undefined ? [] : ticketFacts(row, statusFlow)
  return (
    <div
      className={
        inTopBar
          ? 'flex min-w-0 flex-1 items-center gap-3 overflow-hidden whitespace-nowrap'
          : 'flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-surface px-3 py-2 shadow-surface'
      }
      data-testid="ticket-info"
    >
      {row === undefined ? (
        <span className="text-sm font-medium">{ticketKey}</span>
      ) : (
        <>
          <KeyPill ticketKey={ticketKey} url={row.url} />
          <ParentLink row={row} />
        </>
      )}
      {row === undefined ? null : (
        // On a card two lines before the cut: the facts and buttons beside it would otherwise leave a stub.
        <Tip
          className={
            inTopBar
              ? 'min-w-0 shrink-[4] truncate text-sm'
              : 'min-w-48 flex-1 line-clamp-2 text-base'
          }
          content={row.ticket.summary}
          whenTruncated
        >
          {row.ticket.summary}
        </Tip>
      )}
      {facts.length === 0 ? null : (
        <span className={`text-sm text-muted${inTopBar ? ' min-w-0 truncate' : ''}`}>
          {facts.map((fact, index) => (
            <span key={fact.label ?? fact.value}>
              {index === 0 ? null : ' · '}
              {fact.label === null ? null : `${fact.label} `}
              <span className={fact.className}>{fact.value}</span>
            </span>
          ))}
        </span>
      )}
      <PrPills prs={prs} repoLabels={repoLabels} />
      <TicketDelivery prs={prs} deploy={work?.deploys[ticketKey]} />
      <span className={`flex items-center gap-1${inTopBar ? '' : ' ml-auto'}`}>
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
      </span>
      {readyToTest.dialog}
      {readyToTest.message === null ? null : (
        <p className={`m-0 text-sm text-muted ${inTopBar ? 'truncate' : 'w-full'}`} role="status">
          {readyToTest.message}
        </p>
      )}
    </div>
  )
}

interface TicketInfoToggleProps {
  readonly open: boolean
  readonly onToggle: () => void
}

// A phone's button for the ticket bar, at the end of the pane tab row.
export function TicketInfoToggle({ open, onToggle }: TicketInfoToggleProps): React.JSX.Element {
  return (
    <Button
      isIconOnly
      size="sm"
      variant={open ? 'secondary' : 'ghost'}
      className="ml-auto"
      aria-label={open ? t('workspace.hideTicketDetails') : t('workspace.showTicketDetails')}
      aria-expanded={open}
      onPress={onToggle}
    >
      <CircleInfo aria-hidden="true" />
    </Button>
  )
}

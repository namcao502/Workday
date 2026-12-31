import { Button, Card, Chip } from '@heroui/react'
import type { DueUrgency, Suggestion, WorkView } from '@workmate/core'
import { useState } from 'react'
import { useAccess } from '../api/useMe.js'
import { useSettings } from '../api/useSettings.js'
import { actionErrorText, useWorkActions } from '../api/useWork.js'
import { formatDateOnly, t, type Language } from '../i18n.js'
import { ActionMenu } from '../ui/ActionMenu.js'
import { ConfirmDialog } from '../ui/ConfirmDialog.js'
import { Tip } from '../ui/Tip.js'
import { DueDate } from './DueDate.js'
import { KeyPill } from './KeyPill.js'
import { PriorityText } from './PriorityText.js'
import { StatusText } from './StatusText.js'

const SHOW_MORE_STEP = 10
const DUE_SOON_DAYS = 2 // as core's ticket.ts
const MILLISECONDS_PER_DAY = 86_400_000

type SuggestionsView = NonNullable<WorkView['suggestions']>

interface SuggestionsCardProps {
  readonly suggestions: SuggestionsView
  readonly today: string // "YYYY-MM-DD", from the board view
  readonly language: Language
  readonly narrow: boolean // phone layout: cards instead of the table, as the other views
}

interface DueTextProps {
  readonly suggestion: Suggestion
  readonly today: string
  readonly language: Language
}

function isHighPriority(priority: string | null): boolean {
  const lower = priority?.toLowerCase()
  return lower === 'high' || lower === 'highest'
}

// Red once passed, orange when near, as the board's due dates.
export function suggestionDueUrgency(dueDate: string, today: string): DueUrgency {
  if (dueDate < today) {
    return 'overdue'
  }
  const days = (Date.parse(dueDate) - Date.parse(today)) / MILLISECONDS_PER_DAY
  return days <= DUE_SOON_DAYS ? 'dueSoon' : 'none'
}

// A link when Jira's URL is known, else a plain pill.
function SuggestionKey({
  ticketKey,
  url,
}: {
  readonly ticketKey: string
  readonly url: string | null
}): React.JSX.Element {
  return url === null ? (
    <Chip size="lg" color="accent" className="whitespace-nowrap px-3 text-sm font-medium">
      {ticketKey}
    </Chip>
  ) : (
    <KeyPill ticketKey={ticketKey} url={url} />
  )
}

function SummaryText({ suggestion }: { readonly suggestion: Suggestion }): React.JSX.Element {
  const { similarKey } = suggestion
  return (
    <>
      {suggestion.ticket.summary}
      {similarKey === null ? null : (
        <span className="text-muted"> ({t('board.like', { similarKey })})</span>
      )}
    </>
  )
}

function DueText({ suggestion, today, language }: DueTextProps): React.JSX.Element | null {
  const { dueDate } = suggestion.ticket
  return dueDate === null ? null : (
    <DueDate
      urgency={suggestionDueUrgency(dueDate, today)}
      text={formatDateOnly(dueDate, language)}
    />
  )
}

// The dev priority as P<n>, else Jira's own priority when it is High or Highest; it leads the summary.
function PriorityCell({
  suggestion,
}: {
  readonly suggestion: Suggestion
}): React.JSX.Element | null {
  const { devPriority, priority } = suggestion.ticket
  if (devPriority !== null) {
    return <PriorityText devPriority={devPriority} text={`P${String(devPriority)}`} />
  }
  return priority !== null && isHighPriority(priority) ? (
    <span className="font-medium text-warning">{priority}</span>
  ) : null
}

interface SuggestionListProps {
  readonly items: readonly Suggestion[]
  readonly urlFor: (key: string) => string | null
  readonly today: string
  readonly language: Language
  readonly actionsFor: (key: string) => React.ReactNode
}

function SuggestionTable({
  items,
  urlFor,
  today,
  language,
  actionsFor,
}: SuggestionListProps): React.JSX.Element {
  // Same cell styles as BoardTable, so the views look alike.
  const th = 'px-3 py-2 text-left text-xs font-normal text-muted'
  const td = 'px-3 py-2'
  const thCenter = th.replace('text-left', 'text-center')
  const tdCenter = `${td} whitespace-nowrap text-center`
  return (
    <Card className="animate-fade-in overflow-hidden p-0">
      <table className="w-full text-sm">
        <thead>
          <tr>
            <th className={thCenter}>{t('board.key')}</th>
            <th className={th}>{t('board.summary')}</th>
            <th className={thCenter}>{t('board.type')}</th>
            <th className={thCenter}>{t('board.status')}</th>
            <th className={thCenter}>{t('board.due')}</th>
            <th className={th}>
              <span className="sr-only">{t('board.actions')}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((suggestion) => {
            const { ticket } = suggestion
            return (
              <tr key={ticket.key} data-ticket-key={ticket.key}>
                <td className={tdCenter}>
                  <SuggestionKey ticketKey={ticket.key} url={urlFor(ticket.key)} />
                </td>
                {/* max-w-0 lets the cell shrink, so a long summary cuts to one line. */}
                <td className={`${td} w-full max-w-0`}>
                  <div className="flex items-center gap-2">
                    <PriorityCell suggestion={suggestion} />
                    <Tip className="block min-w-0 truncate" content={ticket.summary} whenTruncated>
                      <SummaryText suggestion={suggestion} />
                    </Tip>
                  </div>
                </td>
                <td className={tdCenter}>{ticket.issueType}</td>
                <td className={tdCenter}>
                  {ticket.status === null ? null : (
                    <StatusText status={ticket.status} statusCategory={null} />
                  )}
                </td>
                <td className={tdCenter}>
                  <DueText suggestion={suggestion} today={today} language={language} />
                </td>
                <td className={`${td} whitespace-nowrap`}>{actionsFor(ticket.key)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </Card>
  )
}

// The phone layout, as BoardCards: key and actions, the summary, then one muted line of facts.
function SuggestionCards({
  items,
  urlFor,
  today,
  language,
  actionsFor,
}: SuggestionListProps): React.JSX.Element {
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {items.map((suggestion) => {
        const { ticket } = suggestion
        return (
          <li key={ticket.key} data-ticket-key={ticket.key}>
            <Card className="gap-1 p-2.5">
              <div className="flex items-center gap-2">
                <SuggestionKey ticketKey={ticket.key} url={urlFor(ticket.key)} />
                <PriorityCell suggestion={suggestion} />
                <span className="flex-1" />
                {actionsFor(ticket.key)}
              </div>
              <div className="[overflow-wrap:anywhere]">
                <SummaryText suggestion={suggestion} />
              </div>
              <div className="flex flex-wrap items-center gap-x-3 text-xs text-muted">
                {ticket.issueType === null ? null : <span>{ticket.issueType}</span>}
                {ticket.status === null ? null : (
                  <StatusText status={ticket.status} statusCategory={null} />
                )}
                {ticket.dueDate === null ? null : (
                  <span>
                    {t('board.due')}{' '}
                    <DueText suggestion={suggestion} today={today} language={language} />
                  </span>
                )}
              </div>
            </Card>
          </li>
        )
      })}
    </ul>
  )
}

// The best tickets of the month's epic nobody has taken, each with Take, and Hide in its menu.
export function SuggestionsCard({
  suggestions,
  today,
  language,
  narrow,
}: SuggestionsCardProps): React.JSX.Element | null {
  const canAct = useAccess().canAct('board')
  const settings = useSettings().data
  const actions = useWorkActions()
  const [shown, setShown] = useState(SHOW_MORE_STEP)
  const [taking, setTaking] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const jira = settings?.config.jira
  const { items, epicKey } = suggestions
  if (items.length === 0) {
    return null
  }
  const left = items.length - shown
  const urlFor = (key: string): string | null =>
    jira === undefined || jira === null ? null : `${jira.baseUrl}/browse/${key}`

  async function take(key: string): Promise<void> {
    setMessage(null)
    try {
      const outcome = await actions.take(key)
      if (!outcome.ok) {
        setMessage(t('board.alreadyTook', { holder: outcome.holder, key }))
      }
    } catch (error: unknown) {
      setMessage(actionErrorText(error))
    }
  }

  async function hide(key: string): Promise<void> {
    setMessage(null)
    try {
      await actions.hideSuggestion(key)
    } catch (error: unknown) {
      setMessage(actionErrorText(error))
    }
  }

  const actionsFor = (key: string): React.ReactNode =>
    canAct ? (
      <div className="flex flex-none justify-end gap-1.5">
        <Button
          variant="secondary"
          size="sm"
          onPress={() => {
            setTaking(key)
          }}
        >
          {t('board.take2')}
        </Button>
        <ActionMenu
          size="sm"
          label={t('board.actionsFor', { ticketKey: key })}
          actions={[
            {
              label: t('board.hide'),
              disabled: false,
              onSelect: () => {
                void hide(key)
              },
            },
          ]}
        />
      </div>
    ) : null

  const listProps = { items: items.slice(0, shown), urlFor, today, language, actionsFor }
  return (
    <div className="flex flex-col gap-3">
      {epicKey === null ? null : (
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted">{t('board.epic')}</span>
          <SuggestionKey ticketKey={epicKey} url={urlFor(epicKey)} />
        </div>
      )}
      {message === null ? null : (
        <p className="text-sm text-muted" role="status">
          {message}
        </p>
      )}
      {taking === null ? null : (
        <ConfirmDialog
          message={t('board.take', { taking })}
          confirmLabel={t('board.take2')}
          tone="primary"
          onConfirm={() => {
            const key = taking
            setTaking(null)
            void take(key)
          }}
          onCancel={() => {
            setTaking(null)
          }}
        />
      )}
      {narrow ? <SuggestionCards {...listProps} /> : <SuggestionTable {...listProps} />}
      {left <= 0 ? null : (
        <div>
          <Button
            variant="secondary"
            size="sm"
            onPress={() => {
              setShown(shown + SHOW_MORE_STEP)
            }}
          >
            {t('board.showMoreLeft', {
              min: String(Math.min(SHOW_MORE_STEP, left)),
              left: String(left),
            })}
          </Button>
        </div>
      )}
    </div>
  )
}

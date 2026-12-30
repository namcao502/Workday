import { Button, Input } from '@heroui/react'
import { Plus } from '@gravity-ui/icons'
import type { TicketCheck } from '@workmate/core'
import { t } from '../i18n.js'
import { TicketRows, type TicketRow } from './TicketRows.js'

export type LogAction = 'add' | 'now' | 'tsc' | 'hrm' | 'off' | 'clear'

interface LogInputProps {
  readonly text: string
  readonly ready: boolean // tickets typed, no problem, nothing running
  readonly working: LogAction | null
  readonly hrmClosed: boolean
  readonly canLog: boolean // both HRM and TSC are connected
  readonly onText: (text: string) => void
  readonly onAction: (action: LogAction) => void
}

// The picked day's entry, inside its card: the tickets, Add, and Log now once something is typed.
export function LogInput(props: LogInputProps): React.JSX.Element {
  const { ready, working, hrmClosed } = props
  const logNow = `${t('timesheet.logNow')}${hrmClosed ? ` ${t('timesheet.after6Pm')}` : ''}`
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex min-w-0 items-center gap-1.5">
        <Input
          variant="secondary"
          className="min-w-0 flex-1"
          aria-label={t('timesheet.tickets')}
          placeholder={t('timesheet.mdp123456')}
          value={props.text}
          onChange={(event) => {
            props.onText(event.target.value)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && ready) {
              props.onAction('add')
            } else if (event.key === 'Escape') {
              props.onText('')
            }
          }}
        />
        <Button
          isIconOnly
          variant="primary"
          className="shrink-0"
          aria-label={t('timesheet.addToQueue')}
          isDisabled={!ready}
          onPress={() => {
            props.onAction('add')
          }}
        >
          <Plus />
        </Button>
      </div>
      {props.text.trim() === '' ? null : (
        <Button
          variant="secondary"
          size="sm"
          className="h-auto min-h-8 max-w-full self-start whitespace-normal py-1 text-left"
          isDisabled={!ready || hrmClosed || !props.canLog}
          onPress={() => {
            props.onAction('now')
          }}
        >
          {working === 'now' ? t('timesheet.working') : logNow}
        </Button>
      )}
    </div>
  )
}

interface TypedTicketsProps {
  readonly typed: readonly TicketRow[]
  readonly checks: Readonly<Record<string, TicketCheck>>
  readonly problem: string | null
  readonly urlFor: (key: string) => string
  readonly onTypedHours: (key: string, minutes: number) => void
  readonly onUseKey: (from: string, to: string) => void
}

// What the entry holds before it is queued: each ticket with its hours, and what is wrong with them.
export function TypedTickets(props: TypedTicketsProps): React.JSX.Element | null {
  const { typed, problem } = props
  if (typed.length === 0 && problem === null) {
    return null
  }
  return (
    <div className="flex flex-col gap-3">
      {problem === null ? null : <p className="text-sm text-danger">{problem}</p>}
      {typed.length === 0 ? null : (
        <div className="flex flex-col gap-1">
          <span className="text-xs font-semibold tracking-wide text-muted">
            {t('timesheet.notAddedYet')}
          </span>
          <TicketRows
            rows={typed}
            checks={props.checks}
            urlFor={props.urlFor}
            onHours={props.onTypedHours}
            onUseKey={props.onUseKey}
          />
        </div>
      )}
    </div>
  )
}

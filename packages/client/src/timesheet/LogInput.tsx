import { Button, Input } from '@heroui/react'
import { Plus } from '@gravity-ui/icons'
import type { TicketCheck } from '@workmate/core'
import { t } from '../i18n.js'
import { DateInput } from '../ui/DateInput.js'
import { ActionMenu } from '../ui/ActionMenu.js'
import { TicketRows, type TicketRow } from './TicketRows.js'

export type LogAction = 'add' | 'now' | 'tsc' | 'hrm' | 'off' | 'clear'

interface LogInputProps {
  readonly date: string
  readonly text: string
  readonly ready: boolean // tickets typed, no problem, nothing running
  readonly working: LogAction | null
  readonly hrmClosed: boolean
  readonly tscConnected: boolean
  readonly hrmConnected: boolean
  readonly queueEmpty: boolean
  readonly onDate: (date: string) => void
  readonly onText: (text: string) => void
  readonly onAction: (action: LogAction) => void
}

// The log row: a date, the tickets and the actions. On a PC it sits in the top bar, so it stays one line.
export function LogInput(props: LogInputProps): React.JSX.Element {
  const { ready, working, hrmClosed, tscConnected, hrmConnected } = props
  const busy = working !== null
  const closedNote = hrmClosed ? ` ${t('timesheet.after6Pm')}` : ''
  const label = (action: LogAction, idle: string): string =>
    working === action ? t('timesheet.working') : idle

  return (
    <div className="flex w-[860px] max-w-full flex-wrap items-center gap-2">
      <DateInput
        label={t('timesheet.date')}
        name="log-date"
        className="w-44"
        value={props.date}
        onChange={props.onDate}
      />
      <Input
        variant="secondary"
        className="min-w-48 flex-1"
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
        aria-label={t('timesheet.addToQueue')}
        isDisabled={!ready}
        onPress={() => {
          props.onAction('add')
        }}
      >
        <Plus />
      </Button>
      <Button
        variant="secondary"
        isDisabled={!ready || hrmClosed || !tscConnected || !hrmConnected}
        onPress={() => {
          props.onAction('now')
        }}
      >
        {label('now', `${t('timesheet.logNow')}${closedNote}`)}
      </Button>
      <ActionMenu
        actions={[
          {
            label: t('timesheet.logOff'),
            disabled: busy || !tscConnected,
            onSelect: () => {
              props.onAction('off')
            },
          },
          {
            label: t('timesheet.logNowTscOnly'),
            disabled: !ready || !tscConnected,
            onSelect: () => {
              props.onAction('tsc')
            },
          },
          {
            label: `${t('timesheet.logNowHrmOnly')}${closedNote}`,
            disabled: !ready || hrmClosed || !hrmConnected,
            onSelect: () => {
              props.onAction('hrm')
            },
          },
          {
            label: t('timesheet.clearQueue'),
            disabled: busy || props.queueEmpty,
            onSelect: () => {
              props.onAction('clear')
            },
          },
        ]}
      />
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

// What the log row holds before it is queued: each ticket with its hours, and what is wrong with them.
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

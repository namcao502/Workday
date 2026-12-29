import { Card } from '@heroui/react'
import { totalTokens, type TicketReport, type TicketReportRow } from '@workmate/core'
import { ChevronDown, ChevronRight } from '@gravity-ui/icons'
import { Fragment } from 'react'
import { KeyPill } from '../board/KeyPill.js'
import { StatusText } from '../board/StatusText.js'
import { t } from '../i18n.js'
import { ReportDetail } from './ReportDetail.js'
import { EMPTY_CELL, formatClaudeTime, formatHours, formatTokens } from './insightsText.js'

interface ReportTableProps {
  readonly report: TicketReport
  readonly selectedKey: string | null
  readonly urlFor: (key: string) => string | null
  readonly onSelect: (key: string) => void // a click on the row opens its detail under it, or closes it
}

// A value with a thin bar scaled to the range's largest, so the big tickets stand out without a chart.
function BarCell({
  text,
  value,
  max,
  fill,
}: {
  readonly text: string
  readonly value: number
  readonly max: number
  readonly fill: string
}): React.JSX.Element {
  const width = max === 0 ? 0 : Math.round((value / max) * 100)
  return (
    <span className="flex items-center gap-2">
      <span className="w-14 flex-none text-right tabular-nums">{text}</span>
      <span className="h-1.5 w-16 flex-none overflow-hidden rounded-full bg-surface-secondary">
        <span
          className={`block h-full rounded-full ${fill}`}
          style={{ width: `${String(width)}%` }}
        />
      </span>
    </span>
  )
}

function numberCell(value: number): string {
  return value === 0 ? EMPTY_CELL : String(value)
}

function hoursCell(row: TicketReportRow, hoursRead: boolean): string {
  return hoursRead && row.hours !== null ? formatHours(row.hours) : EMPTY_CELL
}

function linesCell(row: TicketReportRow): string {
  const commits = row.commits
  return commits === null || commits.commits === 0
    ? EMPTY_CELL
    : `+${String(commits.added)} -${String(commits.deleted)}`
}

function headers(): readonly string[] {
  return [
    t('insights.ticket'),
    t('insights.summary'),
    t('insights.status'),
    t('insights.hours'),
    t('insights.sessions'),
    t('insights.turns'),
    t('insights.claudeTime'),
    'TOKENS',
    'COMMITS',
    t('insights.files'),
    t('insights.lines'),
  ]
}

// The key and status columns hold pills or short labels, so they are centered.
const CENTERED_COLUMNS: ReadonlySet<number> = new Set([0, 2])

export function ReportTable({
  report,
  selectedKey,
  urlFor,
  onSelect,
}: ReportTableProps): React.JSX.Element {
  const maxHours = Math.max(0, ...report.rows.map((row) => row.hours ?? 0))
  const maxTokens = Math.max(0, ...report.rows.map((row) => totalTokens(row.tokens)))
  const th = 'whitespace-nowrap px-3 py-2 text-left text-xs font-medium text-muted'
  const td = 'px-3 py-2 align-top'
  const num = `${td} whitespace-nowrap text-right`
  const centered = `${td} text-center`
  return (
    <Card className="@container overflow-x-auto p-0">
      <table className="w-full min-w-[1100px] text-sm">
        <thead>
          <tr>
            {headers().map((header, index) => (
              <th
                key={header}
                scope="col"
                className={
                  CENTERED_COLUMNS.has(index) ? th.replace('text-left', 'text-center') : th
                }
              >
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {report.rows.map((row) => {
            const url = urlFor(row.ticketKey)
            const open = row.ticketKey === selectedKey
            const Chevron = open ? ChevronDown : ChevronRight
            return (
              <Fragment key={row.ticketKey}>
                <tr
                  onClick={(event) => {
                    // The key's link and the summary's button act for themselves.
                    if (
                      event.target instanceof Element &&
                      event.target.closest('a, button') === null
                    ) {
                      onSelect(row.ticketKey)
                    }
                  }}
                  data-selected={open}
                  className={`cursor-pointer ${open ? 'bg-accent-soft/50' : ''}`}
                >
                  <td className={centered}>
                    {url === null ? row.ticketKey : <KeyPill ticketKey={row.ticketKey} url={url} />}
                  </td>
                  <td className={`${td} min-w-64`}>
                    <button
                      type="button"
                      className="flex w-full cursor-pointer items-start gap-1.5 text-left"
                      aria-expanded={open}
                      onClick={() => {
                        onSelect(row.ticketKey)
                      }}
                    >
                      <Chevron className="mt-0.5 size-4 flex-none text-muted" aria-hidden="true" />
                      <span>{row.facts.summary ?? EMPTY_CELL}</span>
                    </button>
                  </td>
                  <td className={centered}>
                    {row.facts.status === null ? (
                      EMPTY_CELL
                    ) : (
                      <StatusText
                        status={row.facts.status}
                        statusCategory={row.facts.statusCategory}
                      />
                    )}
                  </td>
                  <td className={td}>
                    {report.hoursRead && row.hours !== null ? (
                      <BarCell
                        text={hoursCell(row, report.hoursRead)}
                        value={row.hours}
                        max={maxHours}
                        fill="bg-info"
                      />
                    ) : (
                      <span className="block w-14 text-right">{EMPTY_CELL}</span>
                    )}
                  </td>
                  <td className={num}>{numberCell(row.sessions)}</td>
                  <td className={num}>{numberCell(row.turns)}</td>
                  <td className={num}>{formatClaudeTime(row.claudeSeconds)}</td>
                  <td className={td}>
                    <BarCell
                      text={formatTokens(totalTokens(row.tokens))}
                      value={totalTokens(row.tokens)}
                      max={maxTokens}
                      fill="bg-chart-2"
                    />
                  </td>
                  <td className={num}>{numberCell(row.commits?.commits ?? 0)}</td>
                  <td className={num}>{numberCell(row.commits?.files ?? 0)}</td>
                  <td className={num}>{linesCell(row)}</td>
                </tr>
                {open ? (
                  <tr>
                    <td colSpan={headers().length} className="p-0">
                      {/* As wide as the card, not as the table: a phone scrolls the columns, not the detail. */}
                      <section
                        className="sticky left-0 flex max-h-[28rem] w-[100cqw] flex-col gap-3 overflow-y-auto px-4 py-3"
                        aria-label={row.ticketKey}
                      >
                        <h2 className="heading-card m-0">{row.ticketKey}</h2>
                        <ReportDetail row={row} />
                      </section>
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </Card>
  )
}

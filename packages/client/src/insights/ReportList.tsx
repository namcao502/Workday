import { Card } from '@heroui/react'
import { totalTokens } from '@workmate/core'
import { KeyPill } from '../board/KeyPill.js'
import { StatusText } from '../board/StatusText.js'
import { t } from '../i18n.js'
import { EMPTY_CELL, formatTokens } from './insightsText.js'
import { ReportDetail } from './ReportDetail.js'
import { hoursCell, type ReportTableProps } from './ReportTable.js'

// The report's tickets on a phone, where the table's columns do not fit: hours and tokens under each summary.
// A press opens the same detail as a row of the table, which has the other counts.
export function ReportList({
  report,
  selectedKey,
  urlFor,
  onSelect,
}: ReportTableProps): React.JSX.Element {
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {report.rows.map((row) => {
        const url = urlFor(row.ticketKey)
        const open = row.ticketKey === selectedKey
        const { status, statusCategory, summary } = row.facts
        return (
          <li key={row.ticketKey}>
            <Card className="gap-1 p-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                {url === null ? row.ticketKey : <KeyPill ticketKey={row.ticketKey} url={url} />}
                {status === null ? null : (
                  <StatusText status={status} statusCategory={statusCategory} />
                )}
              </div>
              <button
                type="button"
                className="flex w-full cursor-pointer flex-col gap-1 text-left"
                aria-expanded={open}
                onClick={() => {
                  onSelect(row.ticketKey)
                }}
              >
                <span className="text-sm [overflow-wrap:anywhere]">{summary ?? EMPTY_CELL}</span>
                <span className="flex gap-3 text-xs text-muted tabular-nums">
                  <span>
                    {t('insights.hours')} {hoursCell(row, report.hoursRead)}
                  </span>
                  <span>Tokens {formatTokens(totalTokens(row.tokens))}</span>
                </span>
              </button>
              {open ? (
                <section className="flex flex-col gap-3 pt-2" aria-label={row.ticketKey}>
                  <ReportDetail row={row} />
                </section>
              ) : null}
            </Card>
          </li>
        )
      })}
    </ul>
  )
}

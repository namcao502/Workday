import { ChartColumn } from '@gravity-ui/icons'
import { Card } from '@heroui/react'
import { totalTokens, type TicketReport } from '@workmate/core'
import { useState } from 'react'
import { t } from '../i18n.js'
import { useNarrow } from '../shell/useNarrow.js'
import { EmptyState } from '../ui/EmptyState.js'
import { DayChart, type DayValue } from './DayChart.js'
import { EMPTY_CELL, formatHours, formatTokens } from './insightsText.js'
import { ReportList } from './ReportList.js'
import { ReportTable } from './ReportTable.js'

interface ReportBodyProps {
  readonly report: TicketReport
  readonly urlFor: (key: string) => string | null
}

interface Fact {
  readonly label: string
  readonly value: string
}

function sumOf(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0)
}

function totals(report: TicketReport): readonly Fact[] {
  const rows = report.rows
  const commits = sumOf(rows.map((row) => row.commits?.commits ?? 0))
  const hours = report.hoursRead
    ? formatHours(sumOf(rows.map((row) => row.hours ?? 0)))
    : EMPTY_CELL
  return [
    { label: t('insights.tickets'), value: String(rows.length) },
    { label: t('insights.hours'), value: hours },
    { label: 'Tokens', value: formatTokens(sumOf(rows.map((row) => totalTokens(row.tokens)))) },
    ...(commits === 0
      ? []
      : [
          { label: 'Commits', value: String(commits) },
          {
            label: t('insights.files'),
            value: String(sumOf(rows.map((row) => row.commits?.files ?? 0))),
          },
        ]),
  ]
}

// Every day that has hours or tokens, in order; hours stay null when HRM was not read.
function dayValues(report: TicketReport): readonly DayValue[] {
  const days = [...new Set([...Object.keys(report.hoursByDay), ...Object.keys(report.tokensByDay)])]
  return days.sort().map((day) => ({
    day,
    hours: report.hoursRead ? (report.hoursByDay[day] ?? 0) : null,
    tokens: report.tokensByDay[day] ?? 0,
  }))
}

export function ReportBody({ report, urlFor }: ReportBodyProps): React.JSX.Element {
  const Tickets = useNarrow() ? ReportList : ReportTable
  const [pickedKey, setPickedKey] = useState<string | null>(null) // the ticket whose detail is open
  if (report.rows.length === 0) {
    return (
      <EmptyState
        icon={<ChartColumn aria-hidden="true" />}
        message={t('insights.noWorkInThisRangePick')}
      />
    )
  }
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))] gap-3 max-[719px]:grid-cols-3 max-[719px]:gap-2">
        {totals(report).map((fact) => (
          <Card key={fact.label} className="gap-0 px-4 py-3 max-[719px]:px-3">
            <span className="text-xs font-medium text-muted">{fact.label}</span>
            <span className="text-2xl font-semibold tabular-nums max-[719px]:text-xl">
              {fact.value}
            </span>
          </Card>
        ))}
      </div>
      <DayChart days={dayValues(report)} />
      {report.hoursRead ? null : (
        <p className="text-sm text-muted">{t('insights.hrmHoursCouldNotBeRead')}</p>
      )}
      <Tickets
        report={report}
        selectedKey={pickedKey}
        urlFor={urlFor}
        onSelect={(key) => {
          setPickedKey(key === pickedKey ? null : key)
        }}
      />
    </div>
  )
}

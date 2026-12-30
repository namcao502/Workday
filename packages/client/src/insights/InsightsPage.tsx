import { reportCsv, reportMarkdown, type TicketReport } from '@workmate/core'
import { useState } from 'react'
import { actionErrorText } from '../api/useWork.js'
import { Page } from '../ui/Page.js'
import { useSettings } from '../api/useSettings.js'
import { formatClock, getLanguage, t } from '../i18n.js'
import { ReportBody } from './ReportBody.js'
import { ReportActions, ReportHeader, ReportRange, ReportStatus } from './ReportHeader.js'
import { HoursSwitch } from '../timesheet/HoursSwitch.js'
import { useInsights } from './useInsights.js'
import { LoadError } from '../ui/LoadError.js'
import { SkeletonReport } from '../ui/SkeletonLayouts.js'

const UTF8_BOM = '\uFEFF'

// Saves the CSV with a BOM so Excel reads it as UTF-8.
function downloadCsv(report: TicketReport): void {
  const blob = new Blob([UTF8_BOM, reportCsv(report)], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `workmate-report-${report.range.from}-${report.range.to}.csv`
  link.click()
  URL.revokeObjectURL(url)
}

export function InsightsPage(): React.JSX.Element {
  const insights = useInsights()
  const settings = useSettings().data?.config
  const [notice, setNotice] = useState('')
  const { view } = insights
  const baseUrl = settings?.jira?.baseUrl
  const urlFor = (key: string): string | null =>
    baseUrl === undefined ? null : `${baseUrl}/browse/${key}`

  function copy(): void {
    if (view === null) {
      return
    }
    navigator.clipboard.writeText(reportMarkdown(view.report)).then(
      () => {
        setNotice(t('insights.reportCopiedAsMarkdown'))
      },
      () => {
        setNotice(t('insights.couldNotCopyTheReport'))
      },
    )
  }

  function exportCsv(): void {
    if (view === null) {
      return
    }
    downloadCsv(view.report)
    setNotice(t('insights.reportExportedAsCsv'))
  }

  const readAt =
    view === null
      ? null
      : formatClock(new Date(view.readAt), getLanguage(), settings?.timeZone ?? 'UTC')

  return (
    <Page
      title={t('timesheet.timesheet')}
      wide
      phoneActionsBelow
      actions={
        <div className="flex min-w-0 flex-1 items-center gap-2 max-[1023px]:flex-wrap">
          <HoursSwitch view="insights" />
          <div className="ml-auto flex min-w-0 max-[719px]:order-last max-[719px]:ml-0 max-[719px]:w-full">
            <ReportRange
              range={insights.range}
              onRange={(range) => {
                setNotice('')
                insights.setRange(range)
              }}
            />
          </div>
          <ReportStatus reading={insights.reading} status={notice} />
          <div className="max-[719px]:ml-auto">
            <ReportActions
              reading={insights.reading}
              readAt={readAt}
              hasReport={view !== null}
              onRefresh={insights.reread}
              onCopy={copy}
              onExport={exportCsv}
            />
          </div>
        </div>
      }
    >
      <ReportHeader
        range={insights.range}
        onRange={(range) => {
          setNotice('')
          insights.setRange(range)
        }}
      />
      {/* With a report kept from an earlier read the error is a line above it; with none, the shared card. */}
      {view !== null && insights.error !== null ? (
        <p className="text-sm text-danger" role="alert">
          {actionErrorText(insights.error)}
        </p>
      ) : null}
      {view !== null ? (
        <ReportBody report={view.report} urlFor={urlFor} />
      ) : insights.error === null ? (
        <SkeletonReport label={t('insights.readingTheReport')} />
      ) : (
        <LoadError error={insights.error} onRetry={insights.reread} />
      )}
    </Page>
  )
}

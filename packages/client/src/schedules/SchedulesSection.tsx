import { t } from '../i18n.js'
import { useSettings } from '../api/useSettings.js'
import { actionErrorText } from '../api/useWork.js'
import { JobsCard } from './JobsCard.js'
import { ScanCard } from './ScanCard.js'
import { REFRESH_MS, useMarkSeenOnOpen, useSchedulesView } from './useSchedules.js'
import { SkeletonRows } from '../ui/Skeleton.js'

export function SchedulesSection(): React.JSX.Element {
  const schedules = useSchedulesView(true, REFRESH_MS)
  const config = useSettings().data?.config
  useMarkSeenOnOpen()
  const view = schedules.data

  return (
    <>
      {schedules.error === null ? null : (
        <p className="text-sm text-danger" role="alert">
          {actionErrorText(schedules.error)}
        </p>
      )}
      {view === undefined ? (
        schedules.error === null ? (
          <SkeletonRows label={t('settings.loading')} rows={4} />
        ) : null
      ) : (
        <>
          <ScanCard
            scan={view.scan}
            timeZone={config?.timeZone ?? 'UTC'}
            onRefresh={() => {
              void schedules.refetch()
            }}
          />
          <JobsCard
            jobs={view.jobs}
            timeZone={config?.timeZone ?? 'UTC'}
            pollMinutes={config?.pollMinutes ?? 5}
            logTime={config?.timesheet.logTime ?? '18:00'}
          />
        </>
      )}
    </>
  )
}

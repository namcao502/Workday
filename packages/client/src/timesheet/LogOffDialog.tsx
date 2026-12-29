import { workdaysBetween, type Holiday } from '@workmate/core'
import { useState } from 'react'
import { t, type Language } from '../i18n.js'
import { ConfirmDialog } from '../ui/ConfirmDialog.js'
import { DateInput } from '../ui/DateInput.js'
import { dateLabel } from './timesheetText.js'

interface LogOffDialogProps {
  readonly date: string
  readonly holidays: readonly Holiday[]
  readonly language: Language
  readonly onConfirm: (dates: readonly string[]) => void
  readonly onCancel: () => void
}

// Log OFF for the picked day, or through a later one: a leave of several days skips weekends and holidays.
export function LogOffDialog({
  date,
  holidays,
  language,
  onConfirm,
  onCancel,
}: LogOffDialogProps): React.JSX.Element {
  const [through, setThrough] = useState(date)
  // The day alone is taken as picked, even a Saturday; only a range leaves out the days off.
  const dates = through <= date ? [date] : workdaysBetween(date, through, holidays)
  const message =
    through <= date
      ? t('timesheet.markAsOffInTscThis', { dateLabel: dateLabel(date, language) })
      : t('timesheet.markRangeAsOff', {
          count: String(dates.length),
          from: dateLabel(date, language),
          to: dateLabel(through, language),
        })
  return (
    <ConfirmDialog
      message={message}
      confirmLabel={t('timesheet.logOff2')}
      tone="primary"
      isConfirmDisabled={dates.length === 0}
      onCancel={onCancel}
      onConfirm={() => {
        onConfirm(dates)
      }}
    >
      <div className="flex items-center gap-2">
        <span className="text-sm text-muted">{t('timesheet.offThrough')}</span>
        <DateInput
          label={t('timesheet.offThrough')}
          name="off-through"
          value={through}
          onChange={setThrough}
        />
      </div>
    </ConfirmDialog>
  )
}

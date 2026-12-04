import { normalizeHolidays, type Holiday, type SettingsView } from '@workday/core'
import { useRef, useState } from 'react'
import { useSaveSettings } from '../api/useSettings.js'
import { t } from '../i18n.js'
import { holidayName } from '../timesheet/holidayName.js'
import { Section } from '../ui/Section.js'
import { offerUndo } from '../ui/undo.js'
import { HolidayForm } from './HolidayForm.js'
import { HolidayList } from './HolidayList.js'
import { holidayPeriods, type HolidayPeriod } from './holidayPeriods.js'

export { holidayDateLabel } from './holidayPeriods.js'

// Public holidays the log reminder and the week treat as days off.
export function HolidaysSection({
  settings,
}: {
  readonly settings: SettingsView
}): React.JSX.Element {
  const save = useSaveSettings()
  const [holidays, setHolidays] = useState(settings.config.holidays)
  // An undo runs after later changes, so it adds back to the list as it is then.
  const latest = useRef(holidays)
  // "sv-SE" formats as YYYY-MM-DD.
  const [today] = useState(() =>
    new Date().toLocaleDateString('sv-SE', { timeZone: settings.config.timeZone }),
  )
  const [editing, setEditing] = useState<HolidayPeriod | null>(null)
  const [failed, setFailed] = useState(false)
  const periods = holidayPeriods(holidays, holidayName)

  async function apply(next: readonly Holiday[]): Promise<void> {
    const normalized = normalizeHolidays(next)
    latest.current = normalized
    setHolidays(normalized)
    try {
      await save({ holidays: normalized })
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }

  function without(list: readonly Holiday[], period: HolidayPeriod): readonly Holiday[] {
    return list.filter((holiday) => !period.dates.includes(holiday.date))
  }

  function remove(period: HolidayPeriod, label: string): void {
    const removed = holidays.filter((holiday) => period.dates.includes(holiday.date))
    if (editing?.dates[0] === period.dates[0]) {
      setEditing(null)
    }
    void apply(without(holidays, period))
    offerUndo(t('settings.holidayRemoved', { day: label }), () =>
      apply([...latest.current, ...removed]),
    )
  }

  return (
    <Section title={t('settings.holidays')}>
      <p className="text-sm text-muted">{t('settings.holidaysHint')}</p>
      <HolidayList
        periods={periods}
        today={today}
        editingKey={editing?.dates[0] ?? null}
        onEdit={setEditing}
        onRemove={remove}
      />
      <HolidayForm
        // A new key starts the form over: empty to add, or loaded with the period to edit.
        key={editing?.dates[0] ?? 'new'}
        holidays={holidays}
        today={today}
        editing={editing}
        onSubmit={(added) => {
          void apply([...(editing === null ? holidays : without(holidays, editing)), ...added])
          setEditing(null)
        }}
        onCancel={() => {
          setEditing(null)
        }}
      />
      {failed ? (
        <p className="text-sm text-danger" role="status">
          {t('settings.couldNotSaveTheHolidays')}
        </p>
      ) : null}
    </Section>
  )
}

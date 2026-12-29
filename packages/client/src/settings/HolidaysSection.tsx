import { normalizeHolidays, type Holiday, type SettingsView } from '@workmate/core'
import { useRef, useState } from 'react'
import { Plus } from '@gravity-ui/icons'
import { Button, Modal } from '@heroui/react'
import { useSaveSettings } from '../api/useSettings.js'
import { t } from '../i18n.js'
import { holidayName } from '../timesheet/holidayName.js'
import { Section } from '../ui/Section.js'
import { offerUndo } from '../ui/undo.js'
import { holidaysThrough } from './holidayFill.js'
import { HolidayForm } from './HolidayForm.js'
import { HolidayList } from './HolidayList.js'
import { holidayPeriods, type HolidayPeriod } from './holidayPeriods.js'

// How far ahead the list can be filled; the lunar dates and make-up days are worked out up to it.
const FILL_THROUGH = 2030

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
  // The form's dialog: adding, a period being edited, or closed.
  const [dialog, setDialog] = useState<'add' | HolidayPeriod | null>(null)
  const editing = dialog === 'add' ? null : dialog
  const [failed, setFailed] = useState(false)
  const periods = holidayPeriods(holidays, holidayName)
  const fill = holidaysThrough(Number(today.slice(0, 4)), FILL_THROUGH, holidays)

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
    void apply(without(holidays, period))
    offerUndo(t('settings.holidayRemoved', { day: label }), () =>
      apply([...latest.current, ...removed]),
    )
  }

  function fillAhead(): void {
    const added = new Set(fill.map((holiday) => holiday.date))
    void apply([...holidays, ...fill])
    offerUndo(t('settings.holidaysFilled', { count: String(fill.length) }), () =>
      apply(latest.current.filter((holiday) => !added.has(holiday.date))),
    )
  }

  function confirm(period: HolidayPeriod): void {
    void apply(
      holidays.map((holiday) =>
        period.dates.includes(holiday.date) ? { date: holiday.date, name: holiday.name } : holiday,
      ),
    )
  }

  return (
    <Section title={t('settings.holidays')}>
      <p className="text-sm text-muted">{t('settings.holidaysHint')}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          onPress={() => {
            setDialog('add')
          }}
        >
          <Plus width={14} height={14} aria-hidden="true" />
          {t('settings.newHoliday')}
        </Button>
        <Button size="sm" variant="secondary" isDisabled={fill.length === 0} onPress={fillAhead}>
          {t('settings.fillHolidays', { year: String(FILL_THROUGH) })}
        </Button>
      </div>
      <HolidayList
        periods={periods}
        today={today}
        onEdit={setDialog}
        onRemove={remove}
        onConfirm={confirm}
      />
      {dialog === null ? null : (
        <Modal.Backdrop
          isOpen
          onOpenChange={(open) => {
            if (!open) {
              setDialog(null)
            }
          }}
        >
          <Modal.Container>
            <Modal.Dialog
              aria-label={
                editing === null ? t('settings.newHoliday') : t('settings.editHolidayTitle')
              }
              className="sm:max-w-2xl"
            >
              <Modal.CloseTrigger />
              <Modal.Header>
                <Modal.Heading>
                  {editing === null ? t('settings.newHoliday') : t('settings.editHolidayTitle')}
                </Modal.Heading>
              </Modal.Header>
              <Modal.Body>
                <HolidayForm
                  holidays={holidays}
                  today={today}
                  editing={editing}
                  onSubmit={(added) => {
                    void apply([
                      ...(editing === null ? holidays : without(holidays, editing)),
                      ...added,
                    ])
                    setDialog(null)
                  }}
                  onCancel={() => {
                    setDialog(null)
                  }}
                />
              </Modal.Body>
            </Modal.Dialog>
          </Modal.Container>
        </Modal.Backdrop>
      )}
      {failed ? (
        <p className="text-sm text-danger" role="status">
          {t('settings.couldNotSaveTheHolidays')}
        </p>
      ) : null}
    </Section>
  )
}

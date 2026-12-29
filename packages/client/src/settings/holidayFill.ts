import {
  holidayPlan,
  holidayPresets,
  type Holiday,
  type HolidayPresetId,
  type PlannedHoliday,
} from '@workmate/core'
import { t } from '../i18n.js'
import { holidayName } from '../timesheet/holidayName.js'

// Any year serves: the fixed holidays are the same "MM-DD" every year.
const YEARLY = holidayPresets(2000).filter((preset) =>
  preset.dates.every((date) => date.length === 5),
)

export function presetIdName(id: HolidayPresetId): string {
  switch (id) {
    case 'tet':
      return t('settings.lunarNewYear')
    case 'tetLong':
      return t('settings.lunarNewYearLong')
    case 'hungKings':
      return t('settings.hungKings')
    default: {
      const date = YEARLY.find((preset) => preset.id === id)?.dates[0] ?? ''
      return holidayName({ date, name: null })
    }
  }
}

function plannedName(planned: PlannedHoliday): string {
  switch (planned.kind) {
    case 'tet':
      return t('settings.lunarNewYear')
    case 'hungKings':
      return t('settings.hungKings')
    case 'nationalExtra':
      return t('settings.nationalDayExtra')
    case 'makeUp':
      return t('settings.makeUpFor', { name: planned.of === null ? '' : presetIdName(planned.of) })
  }
}

// The holidays from one year to another that the list does not have yet: the fixed ones every year (unnamed,
// so they read in the app language), the rest as each year's dates, tentative where the government decides.
export function holidaysThrough(
  fromYear: number,
  toYear: number,
  existing: readonly Holiday[],
): readonly Holiday[] {
  const years = Array.from({ length: toYear - fromYear + 1 }, (_, index) => fromYear + index)
  const yearly = YEARLY.flatMap((preset) => preset.dates.map((date) => ({ date, name: null })))
  const dated = years.flatMap((year) =>
    holidayPlan(year).flatMap((planned) => {
      const name = plannedName(planned)
      return planned.dates.map((date) =>
        planned.tentative ? { date, name, tentative: true } : { date, name },
      )
    }),
  )
  const saved = new Set(existing.map((holiday) => holiday.date))
  return [...yearly, ...dated].filter((holiday) => !saved.has(holiday.date))
}

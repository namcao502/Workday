import {
  holidayPresets,
  solarToLunar,
  type Holiday,
  type HolidayPreset,
  type HolidayPresetId,
} from '@workday/core'
import { Button, Input, ListBox, Select, Switch } from '@heroui/react'
import { useState } from 'react'
import { t } from '../i18n.js'
import { holidayName } from '../timesheet/holidayName.js'
import { DateInput } from '../ui/DateInput.js'
import { Segmented } from '../ui/Segmented.js'
import { datesFromTo, holidayDatesLabel, type HolidayPeriod } from './holidayPeriods.js'

// A month at most, so a mistyped year cannot fill the list with a year of holidays.
const MAX_PERIOD_DAYS = 31
const CUSTOM = 'custom'

type Choice = HolidayPresetId | typeof CUSTOM

interface Custom {
  readonly from: string // YYYY-MM-DD: the picker needs a real date, also for a yearly holiday
  readonly to: string
  readonly name: string
  readonly yearly: boolean
}

// The lunar ones are named when added; the yearly ones stay unnamed and read in the app language.
function presetEntries(preset: HolidayPreset): readonly Holiday[] {
  const name =
    preset.id === 'tet' || preset.id === 'tetLong'
      ? t('settings.lunarNewYear')
      : preset.id === 'hungKings'
        ? t('settings.hungKings')
        : null
  return preset.dates.map((date) => ({ date, name }))
}

function presetName(preset: HolidayPreset): string {
  if (preset.id === 'tetLong') {
    return t('settings.lunarNewYearLong')
  }
  return holidayName(presetEntries(preset)[0] ?? { date: '', name: null })
}

// The lunar day of a date, shown beside the typed dates: lunar holidays move against the solar calendar.
function lunarText(date: string): string {
  const lunar = solarToLunar(date)
  const values = { day: String(lunar.day), month: String(lunar.month) }
  return lunar.leap ? t('settings.lunarDateLeap', values) : t('settings.lunarDate', values)
}

// A period back in the form: a yearly one is shown in this year.
function customOf(period: HolidayPeriod | null, today: string): Custom {
  if (period === null) {
    return { from: today, to: today, name: '', yearly: false }
  }
  const full = (date: string): string => (date.length === 5 ? today.slice(0, 5) + date : date)
  const first = period.dates[0] ?? today
  return {
    from: full(first),
    to: full(period.dates[period.dates.length - 1] ?? first),
    name: period.rawName ?? '',
    yearly: period.yearly,
  }
}

function isSaved(preset: HolidayPreset, saved: ReadonlySet<string>): boolean {
  return preset.dates.every((date) => saved.has(date))
}

// The first listed holiday not in the list yet: what the form offers to add.
function firstOpen(
  presets: readonly HolidayPreset[],
  saved: ReadonlySet<string>,
): HolidayPresetId | null {
  return presets.find((preset) => !isSaved(preset, saved))?.id ?? null
}

interface HolidayFormProps {
  readonly holidays: readonly Holiday[]
  readonly today: string // YYYY-MM-DD
  readonly editing: HolidayPeriod | null // a period being changed, always in Custom
  readonly onSubmit: (added: readonly Holiday[]) => void
  readonly onCancel: () => void
}

// Adds a public holiday picked from the list, or typed dates under Custom; an edited period opens in Custom.
export function HolidayForm({
  holidays,
  today,
  editing,
  onSubmit,
  onCancel,
}: HolidayFormProps): React.JSX.Element {
  const thisYear = Number(today.slice(0, 4))
  const [year, setYear] = useState(thisYear)
  const presets = holidayPresets(year)
  const saved = new Set(holidays.map((holiday) => holiday.date))
  const added = new Set(
    presets.filter((preset) => isSaved(preset, saved)).map((preset) => preset.id),
  )
  const [choice, setChoice] = useState<Choice>(
    () => (editing === null ? firstOpen(presets, saved) : null) ?? CUSTOM,
  )
  const [custom, setCustom] = useState<Custom>(() => customOf(editing, today))
  const preset = presets.find((candidate) => candidate.id === choice) ?? null
  const days = datesFromTo(custom.from, custom.to)
  const tooLong = preset === null && days.length > MAX_PERIOD_DAYS
  const isAdded = preset !== null && added.has(preset.id)

  function changeCustom(next: Partial<Custom>): void {
    const merged = { ...custom, ...next }
    // A first day moved past the last one takes the last one with it.
    setCustom(merged.to < merged.from ? { ...merged, to: merged.from } : merged)
  }

  function submit(): void {
    if (preset !== null) {
      onSubmit(presetEntries(preset))
      return
    }
    onSubmit(
      days.map((date) => ({ date: custom.yearly ? date.slice(5) : date, name: custom.name })),
    )
    setCustom(customOf(null, today))
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        {editing === null ? (
          <>
            <Segmented
              label={t('settings.holidayYear')}
              value={String(year)}
              options={[thisYear, thisYear + 1].map((each) => ({
                value: String(each),
                label: String(each),
              }))}
              onChange={(value) => {
                const next = Number(value)
                setYear(next)
                // Another year has other lunar dates: keep the pick only while it can still be added.
                if (choice !== CUSTOM) {
                  const open = firstOpen(holidayPresets(next), saved)
                  const kept = holidayPresets(next).find((each) => each.id === choice)
                  if (kept === undefined || isSaved(kept, saved)) {
                    setChoice(open ?? CUSTOM)
                  }
                }
              }}
            />
            <Select
              aria-label={t('settings.holidayToAdd')}
              variant="secondary"
              className="w-72"
              value={choice}
              disabledKeys={[...added]}
              onChange={(key) => {
                const choices: readonly Choice[] = [...presets.map((each) => each.id), CUSTOM]
                const next = choices.find((id) => id === key)
                if (next !== undefined) {
                  setChoice(next)
                }
              }}
            >
              <Select.Trigger>
                <Select.Value />
                <Select.Indicator />
              </Select.Trigger>
              <Select.Popover>
                <ListBox>
                  {[
                    ...presets.map((each) => (
                      <ListBox.Item key={each.id} id={each.id} textValue={presetName(each)}>
                        {added.has(each.id)
                          ? `${presetName(each)} ${t('settings.alreadyAdded')}`
                          : presetName(each)}
                        <ListBox.ItemIndicator />
                      </ListBox.Item>
                    )),
                    <ListBox.Item key={CUSTOM} id={CUSTOM} textValue={t('settings.customHoliday')}>
                      {t('settings.customHoliday')}
                      <ListBox.ItemIndicator />
                    </ListBox.Item>,
                  ]}
                </ListBox>
              </Select.Popover>
            </Select>
          </>
        ) : null}
        {preset === null ? null : (
          <span className="text-sm text-muted">{holidayDatesLabel(preset.dates)}</span>
        )}
      </div>
      {preset !== null ? null : (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm text-muted">{t('settings.holidayFrom')}</span>
          <DateInput
            label={t('settings.holidayFrom')}
            name="holiday-from"
            value={custom.from}
            onChange={(from) => {
              changeCustom({ from })
            }}
          />
          <span className="text-xs text-muted">{lunarText(custom.from)}</span>
          <span className="text-sm text-muted">{t('settings.holidayTo')}</span>
          <DateInput
            label={t('settings.holidayTo')}
            name="holiday-to"
            value={custom.to}
            onChange={(to) => {
              changeCustom({ to })
            }}
          />
          <span className="text-xs text-muted">{lunarText(custom.to)}</span>
          <Input
            aria-label={t('settings.holidayName')}
            placeholder={t('settings.holidayName')}
            variant="secondary"
            className="w-56"
            value={custom.name}
            onChange={(event) => {
              changeCustom({ name: event.target.value })
            }}
          />
          <Switch
            isSelected={custom.yearly}
            onChange={(yearly) => {
              changeCustom({ yearly })
            }}
          >
            <Switch.Content>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              <span className="text-sm">{t('settings.everyYear')}</span>
            </Switch.Content>
          </Switch>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" isDisabled={tooLong || isAdded} onPress={submit}>
          {editing === null ? t('settings.addHoliday') : t('settings.saveHoliday')}
        </Button>
        {editing === null ? null : (
          <Button variant="ghost" size="sm" onPress={onCancel}>
            {t('settings.cancelHolidayEdit')}
          </Button>
        )}
        {tooLong ? (
          <span className="text-sm text-danger" role="status">
            {t('settings.holidayTooLong', { max: String(MAX_PERIOD_DAYS) })}
          </span>
        ) : null}
      </div>
    </div>
  )
}

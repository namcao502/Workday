import {
  Input,
  Label,
  ListBox,
  Select,
  Switch,
  TextArea,
  TextField as HeroTextField,
} from '@heroui/react'
import { useQueryClient } from '@tanstack/react-query'
import {
  SCAN_DAYS,
  SCAN_LIMIT_HOURS,
  startTimeChoices,
  type KnowledgeScanConfig,
} from '@workmate/core'
import { useState } from 'react'
import { queryKeys } from '../api/client.js'
import { useSaveSettings } from '../api/useSettings.js'
import { t } from '../i18n.js'
import { Segmented } from '../ui/Segmented.js'
import { TEXTAREA_GROWS, TEXTAREA_ROWS } from '../ui/TextField.js'
import { dayLabel } from './scheduleFormat.js'

export const DEFAULT_SCAN: KnowledgeScanConfig = {
  enabled: false,
  command: 'pwsh',
  args: ['-NoProfile', '-File', '<path>'],
  day: 'daily',
  time: '09:00',
  limitHours: 2,
  logFile: null,
}

function argsFromText(text: string): readonly string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
}

// Every change is saved at once; the text fields save when they lose focus.
export function ScanForm({
  config,
}: {
  readonly config: KnowledgeScanConfig | null
}): React.JSX.Element {
  const save = useSaveSettings()
  const queryClient = useQueryClient()
  const current = config ?? DEFAULT_SCAN
  const [command, setCommand] = useState(current.command)
  const [argsText, setArgsText] = useState(current.args.join('\n'))
  const [logFile, setLogFile] = useState(current.logFile ?? '')
  const [failed, setFailed] = useState(false)

  // Always sends the text drafts too, so a click right after typing cannot save the old text.
  async function persist(changes: Partial<KnowledgeScanConfig>): Promise<void> {
    const trimmedLog = logFile.trim()
    const next: KnowledgeScanConfig = {
      ...current,
      command: command.trim(),
      args: argsFromText(argsText),
      logFile: trimmedLog === '' ? null : trimmedLog,
      ...changes,
    }
    try {
      await save({ knowledgeScan: next })
      setFailed(false)
      await queryClient.invalidateQueries({ queryKey: queryKeys.schedules })
    } catch {
      setFailed(true)
    }
  }

  function saveText(): void {
    const unchanged =
      command.trim() === current.command &&
      argsText === current.args.join('\n') &&
      logFile.trim() === (current.logFile ?? '')
    if (!unchanged) {
      void persist({})
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <HeroTextField fullWidth value={command} onChange={setCommand} onBlur={saveText}>
        <Label>{t('schedules.command')}</Label>
        <Input id="scan-command" variant="secondary" />
      </HeroTextField>
      <HeroTextField fullWidth value={argsText} onChange={setArgsText} onBlur={saveText}>
        <Label>{t('schedules.argumentsOnePerLine')}</Label>
        <TextArea
          id="scan-args"
          rows={TEXTAREA_ROWS}
          variant="secondary"
          className={`resize-none font-mono ${TEXTAREA_GROWS}`}
        />
      </HeroTextField>
      <HeroTextField fullWidth value={logFile} onChange={setLogFile} onBlur={saveText}>
        <Label>{t('schedules.logFile')}</Label>
        <Input
          id="scan-log-file"
          variant="secondary"
          placeholder={t('schedules.optionalTheScriptWritesItsOwn')}
        />
      </HeroTextField>
      {/* The switch, then when: one row held the switch, seven day segments and the time, and wrapped mid-way. */}
      <div className="flex items-center" data-form-row>
        <Switch
          isSelected={current.enabled}
          onChange={(enabled) => {
            void persist({ enabled })
          }}
        >
          <Switch.Content>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <Label>{t('schedules.runOnSchedule')}</Label>
          </Switch.Content>
        </Switch>
      </div>
      <div className="flex flex-wrap items-center gap-2" data-form-row>
        <span className="text-sm text-muted">{t('schedules.day')}</span>
        <Segmented
          label={t('schedules.day')}
          value={current.day}
          options={SCAN_DAYS.map((day) => ({ value: day, label: dayLabel(day) }))}
          onChange={(day) => {
            void persist({ day })
          }}
        />
        <Select
          aria-label={t('schedules.startTime')}
          variant="secondary"
          className="w-28"
          value={current.time}
          onChange={(key) => {
            if (key !== null) {
              void persist({ time: String(key) })
            }
          }}
        >
          <Select.Trigger>
            <Select.Value />
            <Select.Indicator />
          </Select.Trigger>
          <Select.Popover>
            <ListBox>
              {startTimeChoices(current.time).map((time) => (
                <ListBox.Item key={time} id={time} textValue={time}>
                  {time}
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
            </ListBox>
          </Select.Popover>
        </Select>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted">{t('schedules.stopARunAfterHours')}</span>
        <Segmented
          label={t('schedules.timeLimit')}
          value={String(current.limitHours)}
          options={SCAN_LIMIT_HOURS.map((hours) => ({
            value: String(hours),
            label: `${String(hours)} h`,
          }))}
          onChange={(hours) => {
            const limit = SCAN_LIMIT_HOURS.find((choice) => String(choice) === hours)
            if (limit !== undefined) {
              void persist({ limitHours: limit })
            }
          }}
        />
      </div>
      {failed ? (
        <p className="text-sm text-danger" role="status">
          {t('schedules.couldNotSaveTheScanSettings')}
        </p>
      ) : null}
    </div>
  )
}

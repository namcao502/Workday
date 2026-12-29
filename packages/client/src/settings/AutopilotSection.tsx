import {
  AUTOPILOT_ACTIONS,
  type AutopilotConfig,
  type AutopilotMode,
  type SettingsView,
} from '@workmate/core'
import { Button, Description, Label, Switch } from '@heroui/react'
import { useState } from 'react'
import { useSaveSettings } from '../api/useSettings.js'
import { openAutopilot } from '../autopilot/AutopilotHost.js'
import { actionText } from '../autopilot/autopilotText.js'
import { t } from '../i18n.js'
import { ReadOnlyArea } from './ReadOnlyArea.js'
import { Section } from '../ui/Section.js'
import { Segmented } from '../ui/Segmented.js'

const PER_HOUR_CHOICES: readonly number[] = [1, 3, 5, 10]
const MIN_BEHIND_CHOICES: readonly number[] = [10, 20, 50, 100]

const MODE_OPTIONS: readonly { readonly value: AutopilotMode; readonly label: () => string }[] = [
  { value: 'auto', label: () => t('autopilot.modeAuto') },
  { value: 'ask', label: () => t('autopilot.modeAsk') },
  { value: 'off', label: () => t('autopilot.modeOff') },
]

export function AutopilotSection({
  settings,
}: {
  readonly settings: SettingsView
}): React.JSX.Element {
  const save = useSaveSettings()
  const [config, setConfig] = useState(settings.config.autopilot)
  const [failed, setFailed] = useState(false)

  async function apply(change: Partial<AutopilotConfig>): Promise<void> {
    const next = { ...config, ...change }
    setConfig(next)
    try {
      await save({ autopilot: next })
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }

  return (
    <Section title={t('autopilot.title')}>
      <p className="text-sm text-muted">{t('autopilot.intro')}</p>
      <ReadOnlyArea>
        <Switch
          isSelected={config.enabled}
          onChange={(selected) => {
            void apply({ enabled: selected })
          }}
        >
          <Switch.Content>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <div className="flex flex-col">
              <Label>{t('autopilot.enabled')}</Label>
              <Description>{t('autopilot.enabledHint')}</Description>
            </div>
          </Switch.Content>
        </Switch>
        {config.enabled ? (
          <>
            <Switch
              isSelected={config.paused}
              onChange={(selected) => {
                void apply({ paused: selected })
              }}
            >
              <Switch.Content>
                <Switch.Control>
                  <Switch.Thumb />
                </Switch.Control>
                <div className="flex flex-col">
                  <Label>{t('autopilot.askEverything')}</Label>
                  <Description>{t('autopilot.askEverythingHint')}</Description>
                </div>
              </Switch.Content>
            </Switch>
            {AUTOPILOT_ACTIONS.map((action) => (
              <div key={action} className="flex flex-wrap items-center gap-3">
                <span className="min-w-64 text-sm text-muted">{actionText(action)}</span>
                <Segmented<AutopilotMode>
                  label={actionText(action)}
                  value={config.modes[action]}
                  options={MODE_OPTIONS.map((option) => ({
                    value: option.value,
                    label: option.label(),
                  }))}
                  onChange={(mode) => {
                    void apply({ modes: { ...config.modes, [action]: mode } })
                  }}
                />
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-3">
              <span className="min-w-64 text-sm text-muted">{t('autopilot.maxPerHour')}</span>
              <Segmented<string>
                label={t('autopilot.maxPerHour')}
                value={String(config.maxAutoPerHour)}
                options={PER_HOUR_CHOICES.map((count) => ({
                  value: String(count),
                  label: t('autopilot.perHour', { count }),
                }))}
                onChange={(next) => {
                  void apply({ maxAutoPerHour: Number(next) })
                }}
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <span className="min-w-64 text-sm text-muted">{t('autopilot.minBehind')}</span>
              <Segmented<string>
                label={t('autopilot.minBehind')}
                value={String(config.minBehind)}
                options={MIN_BEHIND_CHOICES.map((count) => ({
                  value: String(count),
                  label: t('autopilot.commits', { count }),
                }))}
                onChange={(next) => {
                  void apply({ minBehind: Number(next) })
                }}
              />
            </div>
            <Switch
              isSelected={config.workHoursOnly}
              onChange={(selected) => {
                void apply({ workHoursOnly: selected })
              }}
            >
              <Switch.Content>
                <Switch.Control>
                  <Switch.Thumb />
                </Switch.Control>
                <div className="flex flex-col">
                  <Label>{t('autopilot.workHoursOnly')}</Label>
                  <Description>{t('autopilot.workHoursOnlyHint')}</Description>
                </div>
              </Switch.Content>
            </Switch>
          </>
        ) : null}
      </ReadOnlyArea>
      <div>
        <Button variant="secondary" onPress={openAutopilot}>
          {t('autopilot.openRequests')}
        </Button>
      </div>
      {failed ? (
        <p className="text-sm text-danger" role="status">
          {t('autopilot.couldNotSave')}
        </p>
      ) : null}
    </Section>
  )
}

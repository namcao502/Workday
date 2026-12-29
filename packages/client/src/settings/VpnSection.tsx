import type { SettingsView } from '@workmate/core'
import { Button } from '@heroui/react'
import { useState } from 'react'
import { actionErrorText } from '../api/useWork.js'
import { useRemote } from '../api/useRemote.js'
import { useSaveSettings } from '../api/useSettings.js'
import { t } from '../i18n.js'
import { DraftNote, useSettingsDraft } from './settingsDraft.js'
import { Section } from '../ui/Section.js'
import { vpnFormOf, vpnFromForm, type VpnForm } from './vpnForm.js'
import { VpnSettings } from './VpnSettings.js'

function VpnBody({ settings }: { readonly settings: SettingsView }): React.JSX.Element {
  const save = useSaveSettings()
  const remote = useRemote()
  // Before VPN was ever saved the PC's first address is filled in, once the status brings it.
  const draft = useSettingsDraft<VpnForm>(
    'vpn',
    vpnFormOf(settings.config.vpn, remote.data?.vpn.addresses ?? []),
  )
  const { form } = draft
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ readonly ok: boolean; readonly text: string } | null>(
    null,
  )

  function change(changes: Partial<VpnForm>): void {
    draft.change(changes)
    setProblem(null)
  }

  async function runSave(): Promise<void> {
    const checked = vpnFromForm(form)
    if ('problem' in checked) {
      setProblem(checked.problem)
      return
    }
    setBusy(true)
    try {
      await save({ vpn: checked.vpn })
      draft.discard()
      setMessage({ ok: true, text: t('settings.saved') })
    } catch (error: unknown) {
      setMessage({ ok: false, text: actionErrorText(error) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section title={t('settings.vpnAccess')}>
      <VpnSettings
        form={form}
        onChange={change}
        saved={settings.config.vpn}
        status={remote.data?.vpn}
        problem={problem}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          size="sm"
          isDisabled={busy}
          onPress={() => {
            void runSave()
          }}
        >
          {t('settings.save')}
        </Button>
        <DraftNote draft={draft} />
      </div>
      {message === null ? null : (
        <p className={message.ok ? 'text-sm text-success' : 'text-sm text-danger'} role="status">
          {message.text}
        </p>
      )}
    </Section>
  )
}

export function VpnSection({ settings }: { readonly settings: SettingsView }): React.JSX.Element {
  return <VpnBody settings={settings} />
}

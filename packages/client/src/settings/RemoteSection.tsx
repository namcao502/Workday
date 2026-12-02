import type { SettingsView } from '@workday/core'
import { useState } from 'react'
import { useRemote, useRemoteActions } from '../api/useRemote.js'
import { t } from '../i18n.js'
import { Section } from '../ui/Section.js'
import { RemoteActivity } from './RemoteActivity.js'
import { RemoteDevices, type RunRemote } from './RemoteDevices.js'
import { RemotePairing } from './RemotePairing.js'
import { SkeletonRows } from '../ui/Skeleton.js'

// Pairing, the paired devices and their activity; VPN and Cloudflare have their own cards.
function RemoteBody({ settings }: { readonly settings: SettingsView }): React.JSX.Element {
  const remote = useRemote()
  const actions = useRemoteActions()
  const [failed, setFailed] = useState(false)

  const run: RunRemote = (action) => {
    setFailed(false)
    action().catch(() => {
      setFailed(true)
    })
  }

  const { language, timeZone } = settings.config
  return (
    <Section title={t('settings.devices')}>
      {failed ? (
        <p className="text-sm text-danger" role="status">
          {t('settings.couldNotReachTheWorkdayServer2')}
        </p>
      ) : null}
      {remote.data === undefined ? (
        failed ? null : (
          <SkeletonRows label={t('settings.loading')} rows={3} />
        )
      ) : (
        <>
          <RemotePairing
            pairing={remote.data.pairing}
            remote={settings.config.remote}
            vpn={remote.data.vpn}
            devTunnel={settings.config.devTunnel}
            devTunnelStatus={remote.data.devTunnel}
            actions={actions}
            run={run}
          />
          <RemoteDevices
            devices={remote.data.devices}
            actions={actions}
            run={run}
            language={language}
            timeZone={timeZone}
          />
          <RemoteActivity activity={remote.data.activity} language={language} timeZone={timeZone} />
        </>
      )}
    </Section>
  )
}

export function RemoteSection({
  settings,
}: {
  readonly settings: SettingsView
}): React.JSX.Element {
  return <RemoteBody settings={settings} />
}

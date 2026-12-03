import type { RemoteDevice, RemoteVia, SettingsView } from '@workday/core'
import { useState } from 'react'
import { useRemote, useRemoteActions } from '../api/useRemote.js'
import { t } from '../i18n.js'
import { Section } from '../ui/Section.js'
import { RemoteActivity } from './RemoteActivity.js'
import { RemoteDevices, type RunRemote } from './RemoteDevices.js'
import { RemotePairing } from './RemotePairing.js'
import { SkeletonRows } from '../ui/Skeleton.js'

interface RemoteSectionProps {
  readonly settings: SettingsView
  readonly via: RemoteVia
}

// A device's cookie works on one origin only, so it belongs to one way in. One paired before the way was
// kept is listed under VPN until its next request tells the server.
function belongsTo(device: RemoteDevice, via: RemoteVia): boolean {
  return device.via === via || (device.via === null && via === 'vpn')
}

// The devices card under VPN, Dev Tunnels and Cloudflare: pairing through that way, its devices, their activity.
function RemoteBody({ settings, via }: RemoteSectionProps): React.JSX.Element {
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
  const devices = (remote.data?.devices ?? []).filter((device) => belongsTo(device, via))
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
            via={via}
            pairing={remote.data.pairing}
            remote={settings.config.remote}
            vpn={remote.data.vpn}
            devTunnel={settings.config.devTunnel}
            devTunnelStatus={remote.data.devTunnel}
            actions={actions}
            run={run}
          />
          <RemoteDevices
            devices={devices}
            allDevices={remote.data.devices}
            actions={actions}
            run={run}
            language={language}
            timeZone={timeZone}
          />
          <RemoteActivity
            activity={remote.data.activity.filter((entry) =>
              devices.some((device) => device.id === entry.deviceId),
            )}
            language={language}
            timeZone={timeZone}
          />
        </>
      )}
    </Section>
  )
}

export function RemoteSection({ settings, via }: RemoteSectionProps): React.JSX.Element {
  return <RemoteBody settings={settings} via={via} />
}

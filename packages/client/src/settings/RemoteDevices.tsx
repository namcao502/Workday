import type { RemoteDevice } from '@workday/core'
import { Button, Input, Switch } from '@heroui/react'
import { useState } from 'react'
import type { RemoteActions } from '../api/useRemote.js'
import { formatShortDate, t, type Language } from '../i18n.js'
import { ConfirmDialog } from '../ui/ConfirmDialog.js'
import { Tip } from '../ui/Tip.js'
import { viaName } from './remoteVia.js'

export type RunRemote = (action: () => Promise<void>) => void

interface RemoteDevicesProps {
  readonly devices: readonly RemoteDevice[] // the ones this card lists
  readonly allDevices: readonly RemoteDevice[] // every way's, to spot the same phone twice
  readonly actions: RemoteActions
  readonly run: RunRemote
  readonly language: Language
  readonly timeZone: string
}

function DeviceName({
  device,
  onRename,
}: {
  readonly device: RemoteDevice
  readonly onRename: (name: string) => void
}): React.JSX.Element {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(device.name)

  if (!editing) {
    return (
      <Tip content={t('settings.clickToRename')}>
        <Button
          variant="secondary"
          size="sm"
          onPress={() => {
            setDraft(device.name)
            setEditing(true)
          }}
        >
          {device.name}
        </Button>
      </Tip>
    )
  }
  return (
    <Input
      variant="secondary"
      aria-label={t('settings.deviceName')}
      value={draft}
      autoFocus
      onChange={(event) => {
        setDraft(event.target.value)
      }}
      onBlur={() => {
        setEditing(false)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          setEditing(false)
        } else if (event.key === 'Enter') {
          const name = draft.trim()
          setEditing(false)
          if (name !== '' && name !== device.name) {
            onRename(name)
          }
        }
      }}
    />
  )
}

// Another device with this one's name that also has push on: most likely the same phone, paired a second
// way, so each notification would arrive twice.
function pushTwin(device: RemoteDevice, devices: readonly RemoteDevice[]): RemoteDevice | null {
  const name = device.name.trim().toLowerCase()
  if (!device.pushEnabled) {
    return null
  }
  return (
    devices.find(
      (other) =>
        other.id !== device.id && other.pushEnabled && other.name.trim().toLowerCase() === name,
    ) ?? null
  )
}

function DeviceRow({
  device,
  allDevices,
  actions,
  run,
  language,
  timeZone,
}: RemoteDevicesProps & { readonly device: RemoteDevice }): React.JSX.Element {
  const [confirming, setConfirming] = useState(false)
  const [pushMessage, setPushMessage] = useState<string | null>(null)
  const twin = pushTwin(device, allDevices)

  async function testPush(): Promise<void> {
    const ok = await actions.sendTestPush(device.id)
    setPushMessage(ok ? t('settings.testPushSent') : t('settings.testPushFailed'))
  }

  return (
    <li className="flex flex-col gap-2 rounded-2xl bg-surface-secondary p-3">
      <div className="flex flex-wrap items-center gap-2">
        <DeviceName
          device={device}
          onRename={(name) => {
            run(() => actions.updateDevice(device.id, { name }))
          }}
        />
        {device.via === null ? (
          <span className="rounded-full bg-surface px-2 text-xs text-muted">
            {t('settings.viaUnknown')}
          </span>
        ) : null}
        <span className="text-sm text-muted">{device.email ?? ''}</span>
        <span className="text-sm text-muted">
          {device.lastSeenAt === null
            ? t('settings.neverSeen')
            : formatShortDate(new Date(device.lastSeenAt), language, timeZone)}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Switch
          isSelected={device.pushEnabled}
          isDisabled={!device.hasPushSubscription}
          onChange={(selected) => {
            run(() => actions.updateDevice(device.id, { pushEnabled: selected }))
          }}
        >
          <Switch.Content>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            {t('settings.push')}
          </Switch.Content>
        </Switch>
        <Button
          variant="secondary"
          size="sm"
          isDisabled={!device.hasPushSubscription}
          onPress={() => {
            run(testPush)
          }}
        >
          {t('settings.sendTestPush')}
        </Button>
        <Button
          variant="danger"
          size="sm"
          onPress={() => {
            setConfirming(true)
          }}
        >
          {t('settings.revoke')}
        </Button>
      </div>
      {twin === null ? null : (
        <p className="text-sm text-warning">
          {t('settings.pushAlsoOn', {
            name: twin.name,
            via: twin.via === null ? t('settings.viaUnknown') : viaName(twin.via),
          })}
        </p>
      )}
      {pushMessage === null ? null : (
        <p className="text-sm text-muted" role="status">
          {pushMessage}
        </p>
      )}
      {confirming ? (
        <ConfirmDialog
          message={t('settings.revokeItMustPairAgain', { name: device.name })}
          confirmLabel={t('settings.revoke')}
          onConfirm={() => {
            setConfirming(false)
            run(() => actions.revokeDevice(device.id))
          }}
          onCancel={() => {
            setConfirming(false)
          }}
        />
      ) : null}
    </li>
  )
}

export function RemoteDevices(props: RemoteDevicesProps): React.JSX.Element {
  if (props.devices.length === 0) {
    return <p className="text-sm text-muted">{t('settings.noPairedDevicesYet')}</p>
  }
  return (
    <ul className="flex flex-col gap-2">
      {props.devices.map((device) => (
        <DeviceRow key={device.id} {...props} device={device} />
      ))}
    </ul>
  )
}

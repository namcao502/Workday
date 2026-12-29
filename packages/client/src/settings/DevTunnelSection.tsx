import type { DevTunnelConfig, DevTunnelStatusView, SettingsView } from '@workmate/core'
import { Button, Switch } from '@heroui/react'
import { useState } from 'react'
import { actionErrorText } from '../api/useWork.js'
import { useRemote, useRemoteActions, type RemoteActions } from '../api/useRemote.js'
import { useSaveSettings } from '../api/useSettings.js'
import { t } from '../i18n.js'
import { ConfirmDialog } from '../ui/ConfirmDialog.js'
import { Section } from '../ui/Section.js'
import { Skeleton } from '../ui/Skeleton.js'
import { TextField } from '../ui/TextField.js'
import { Tip } from '../ui/Tip.js'
import { QR_WIDTH, useQrDataUrl } from './useQrDataUrl.js'

type Run = (action: () => Promise<void>) => Promise<void>

function tunnelText(status: DevTunnelStatusView): string {
  switch (status.tunnel) {
    case 'off':
      return t('settings.tunnelOff')
    case 'starting':
      return t('settings.tunnelStarting')
    case 'running':
      return t('settings.tunnelRunning')
    case 'failed':
      return t('settings.tunnelFailed')
  }
}

function copy(text: string): void {
  void navigator.clipboard.writeText(text)
}

interface PendingButtonProps {
  readonly label: string
  readonly busy: boolean
  readonly onPress: () => void
  readonly variant?: 'primary' | 'secondary'
}

function ActionButton({
  label,
  busy,
  onPress,
  variant = 'primary',
}: PendingButtonProps): React.JSX.Element {
  return (
    <Button variant={variant} size="sm" isDisabled={busy} onPress={onPress}>
      {label}
    </Button>
  )
}

interface CliStepProps {
  readonly cliPath: string
  readonly onCliPath: (value: string) => void
  readonly busy: boolean
  readonly onCheck: () => void
}

function CliMissingStep({ cliPath, onCliPath, busy, onCheck }: CliStepProps): React.JSX.Element {
  return (
    <>
      <p className="text-sm">{t('settings.devTunnelInstallHint')}</p>
      <TextField
        id="dev-tunnel-cli-path"
        label={t('settings.devTunnelCliPath')}
        hint={t('settings.devTunnelCliPathHint')}
        value={cliPath}
        onChange={onCliPath}
      />
      <div className="flex flex-wrap items-center gap-2">
        <ActionButton
          label={t('settings.devTunnelCheckAgain')}
          variant="secondary"
          busy={busy}
          onPress={onCheck}
        />
      </div>
    </>
  )
}

function SignInStep({
  status,
  busy,
  onSignIn,
}: {
  readonly status: DevTunnelStatusView
  readonly busy: boolean
  readonly onSignIn: () => void
}): React.JSX.Element {
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <ActionButton label={t('settings.devTunnelSignIn')} busy={busy} onPress={onSignIn} />
      </div>
      {status.login === null ? null : (
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm text-muted">{t('settings.devTunnelSignInHint')}</p>
          <Tip content={t('settings.clickToCopy')}>
            <Button
              variant="secondary"
              size="sm"
              onPress={() => {
                if (status.login !== null) {
                  copy(status.login.code)
                }
              }}
            >
              {status.login.code}
            </Button>
          </Tip>
          <a className="text-sm underline" href={status.login.url} target="_blank" rel="noreferrer">
            {t('settings.devTunnelOpenSignIn')}
          </a>
        </div>
      )}
    </>
  )
}

interface TunnelStepProps {
  readonly config: DevTunnelConfig
  readonly status: DevTunnelStatusView
  readonly busy: boolean
  readonly onEnabled: (enabled: boolean) => void
  readonly onRecreate: () => void
}

function TunnelStep({
  config,
  status,
  busy,
  onEnabled,
  onRecreate,
}: TunnelStepProps): React.JSX.Element {
  const [confirming, setConfirming] = useState(false)
  const url = `https://${config.publicHost}`
  // Scanned from the phone to open the tunnel there; pointless while it is switched off.
  const qr = useQrDataUrl(config.enabled ? url : null)
  return (
    <>
      <Switch isSelected={config.enabled} isDisabled={busy} onChange={onEnabled}>
        <Switch.Content>
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
          {t('settings.devTunnelEnabled')}
        </Switch.Content>
      </Switch>
      <p className={status.tunnel === 'failed' ? 'text-sm text-danger' : 'status'}>
        {tunnelText(status)}
        {status.tunnel === 'failed' && status.tunnelDetail !== null
          ? `: ${status.tunnelDetail}`
          : null}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted">{t('settings.devTunnelPublicUrl')}</span>
        <span className="text-sm">{url}</span>
        <ActionButton
          label={t('settings.devTunnelCopy')}
          variant="secondary"
          busy={false}
          onPress={() => {
            copy(url)
          }}
        />
        <ActionButton
          label={t('settings.devTunnelRecreate')}
          variant="secondary"
          busy={busy}
          onPress={() => {
            setConfirming(true)
          }}
        />
      </div>
      {qr === null ? null : <img src={qr} alt={url} width={QR_WIDTH} height={QR_WIDTH} />}
      {confirming ? (
        <ConfirmDialog
          message={t('settings.devTunnelRecreateConfirm')}
          confirmLabel={t('settings.devTunnelRecreate')}
          tone="primary"
          onConfirm={() => {
            setConfirming(false)
            onRecreate()
          }}
          onCancel={() => {
            setConfirming(false)
          }}
        />
      ) : null}
    </>
  )
}

function useDevTunnelRun(): { readonly busy: boolean; readonly message: string | null; run: Run } {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const run: Run = async (action) => {
    setBusy(true)
    setMessage(null)
    try {
      await action()
    } catch (error: unknown) {
      setMessage(actionErrorText(error))
    } finally {
      setBusy(false)
    }
  }
  return { busy, message, run }
}

function stepFor(
  status: DevTunnelStatusView,
  saved: DevTunnelConfig | null,
): 'cli' | 'signIn' | 'create' | 'tunnel' {
  if (saved !== null) {
    return 'tunnel'
  }
  if (!status.cliFound) {
    return 'cli'
  }
  return status.account === null ? 'signIn' : 'create'
}

function DevTunnelBody({ settings }: { readonly settings: SettingsView }): React.JSX.Element {
  const save = useSaveSettings()
  const remote = useRemote()
  const actions: RemoteActions = useRemoteActions()
  const { busy, message, run } = useDevTunnelRun()
  const [cliPath, setCliPath] = useState('')
  const saved = settings.config.devTunnel
  const status = remote.data?.devTunnel

  // The CLI path can only be stored with a tunnel, so it is kept here until one is created.
  async function createAndSave(): Promise<void> {
    const created = await actions.createDevTunnel()
    const path = saved === null ? cliPath.trim() : (saved.cliPath ?? '')
    await save({
      devTunnel: {
        enabled: true,
        tunnelId: created.tunnelId,
        publicHost: created.publicHost,
        cliPath: path === '' ? null : path,
      },
    })
  }

  function body(view: DevTunnelStatusView): React.JSX.Element {
    const step = stepFor(view, saved)
    if (step === 'tunnel' && saved !== null) {
      return (
        <>
          {/* The CLI's refresh token can lapse (password change, admin policy); then hosting fails until it signs in again. */}
          {view.cliFound && view.account === null ? (
            <SignInStep
              status={view}
              busy={busy}
              onSignIn={() => {
                void run(actions.devTunnelLogin)
              }}
            />
          ) : null}
          <TunnelStep
            config={saved}
            status={view}
            busy={busy}
            onEnabled={(enabled) => {
              void run(async () => {
                await save({ devTunnel: { ...saved, enabled } })
              })
            }}
            onRecreate={() => {
              void run(createAndSave)
            }}
          />
        </>
      )
    }
    if (step === 'cli') {
      return (
        <CliMissingStep
          cliPath={cliPath}
          onCliPath={setCliPath}
          busy={busy}
          onCheck={() => {
            void run(actions.devTunnelRefresh)
          }}
        />
      )
    }
    if (step === 'signIn') {
      return (
        <SignInStep
          status={view}
          busy={busy}
          onSignIn={() => {
            void run(actions.devTunnelLogin)
          }}
        />
      )
    }
    return (
      <>
        <p className="text-sm">{t('settings.devTunnelSignedIn', { email: view.account ?? '' })}</p>
        <div className="flex flex-wrap items-center gap-2">
          <ActionButton
            label={t('settings.devTunnelCreate')}
            busy={busy}
            onPress={() => {
              void run(createAndSave)
            }}
          />
        </div>
      </>
    )
  }

  return (
    <Section title={t('settings.devTunnelsTitle')}>
      {status === undefined ? <Skeleton className="h-4 w-48" /> : body(status)}
      {message === null ? null : (
        <p className="text-sm text-danger" role="status">
          {message}
        </p>
      )}
      <p className="text-sm text-muted">{t('settings.devTunnelPhoneNote')}</p>
    </Section>
  )
}

export function DevTunnelSection({
  settings,
}: {
  readonly settings: SettingsView
}): React.JSX.Element {
  return <DevTunnelBody settings={settings} />
}

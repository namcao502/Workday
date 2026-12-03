import type {
  DevTunnelConfig,
  DevTunnelStatusView,
  PairingView,
  RemoteConfig,
  RemoteVia,
  VpnStatusView,
} from '@workday/core'
import { Button } from '@heroui/react'
import { useEffect, useState } from 'react'
import type { RemoteActions } from '../api/useRemote.js'
import { t } from '../i18n.js'
import type { RunRemote } from './RemoteDevices.js'
import { Tip } from '../ui/Tip.js'
import { QR_WIDTH, useQrDataUrl } from './useQrDataUrl.js'

const TICK_MS = 1000
const SECONDS_PER_MINUTE = 60

function useNowMs(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) {
      return undefined
    }
    const timer = setInterval(() => {
      setNow(Date.now())
    }, TICK_MS)
    return () => {
      clearInterval(timer)
    }
  }, [active])
  return now
}

function countdown(expiresAt: string, nowMs: number): string {
  const seconds = Math.max(0, Math.ceil((new Date(expiresAt).getTime() - nowMs) / TICK_MS))
  const rest = String(seconds % SECONDS_PER_MINUTE).padStart(2, '0')
  return `${String(Math.floor(seconds / SECONDS_PER_MINUTE))}:${rest}`
}

interface RemotePairingProps {
  readonly pairing: PairingView
  readonly remote: RemoteConfig | null
  readonly vpn: VpnStatusView
  readonly devTunnel: DevTunnelConfig | null
  readonly devTunnelStatus: DevTunnelStatusView
  readonly actions: RemoteActions
  readonly run: RunRemote
  readonly via: RemoteVia // the way this card pairs through
}

// One way a phone can reach the app right now: the link it opens, the QR to scan and what to do there.
interface PairRoute {
  readonly via: RemoteVia
  readonly url: string
  readonly qrLink: string | null // null while the page behind it is closed
  readonly steps: string
}

function pairRoutes(props: RemotePairingProps, pairingShown: boolean): readonly PairRoute[] {
  const { remote, vpn, devTunnel, devTunnelStatus } = props
  const routes: PairRoute[] = []
  if (devTunnel !== null && devTunnelStatus.tunnel === 'running') {
    const url = `https://${devTunnel.publicHost}`
    const account = devTunnelStatus.account ?? ''
    routes.push({
      via: 'devTunnel',
      url,
      qrLink: null, // the Dev Tunnels card above already shows the tunnel's QR
      steps: t('settings.pairStepsDevTunnel', { account }),
    })
  }
  if (vpn.server === 'running' && vpn.httpsUrl !== null) {
    // The certificate setup page only exists while pairing needs it.
    const qrLink = pairingShown ? vpn.setupUrl : null
    routes.push({ via: 'vpn', url: vpn.httpsUrl, qrLink, steps: t('settings.pairStepsVpn') })
  }
  if (remote !== null && remote.enabled) {
    const url = `https://${remote.publicHost}`
    routes.push({ via: 'cloudflare', url, qrLink: url, steps: t('settings.pairStepsCloudflare') })
  }
  return routes
}

function RouteGuide({ route }: { readonly route: PairRoute }): React.JSX.Element {
  const qr = useQrDataUrl(route.qrLink)
  return (
    <div className="flex flex-col items-start gap-2">
      <p className="text-sm">{route.steps}</p>
      {qr === null || route.qrLink === null ? null : (
        <img src={qr} alt={route.qrLink} width={QR_WIDTH} height={QR_WIDTH} />
      )}
      {/* The VPN QR opens the certificate page, not the app, so that link is shown too. */}
      {route.qrLink === null || route.qrLink === route.url ? null : (
        <a className="text-sm underline" href={route.qrLink}>
          {route.qrLink}
        </a>
      )}
      <Tip content={t('settings.clickToCopy')}>
        <Button
          variant="secondary"
          size="sm"
          onPress={() => {
            void navigator.clipboard.writeText(route.url)
          }}
        >
          {route.url}
        </Button>
      </Tip>
    </div>
  )
}

function PendingRequest({
  pending,
  actions,
  run,
}: {
  readonly pending: NonNullable<PairingView['pending']>
  readonly actions: RemoteActions
  readonly run: RunRemote
}): React.JSX.Element {
  const parts = [pending.name, pending.email, pending.ip].filter(
    (part): part is string => part !== null,
  )
  return (
    <div className="flex flex-col gap-2">
      <p>{parts.join(' - ')}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          size="sm"
          onPress={() => {
            run(() => actions.decidePairing('approve'))
          }}
        >
          {t('settings.approve')}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onPress={() => {
            run(() => actions.decidePairing('reject'))
          }}
        >
          {t('settings.reject')}
        </Button>
      </div>
    </div>
  )
}

// Pairs through this card's own way: its QR, steps and link sit next to the code once pairing opens.
export function RemotePairing(props: RemotePairingProps): React.JSX.Element {
  const { pairing, actions, run, via } = props
  const open = pairing.code !== null && pairing.expiresAt !== null
  const now = useNowMs(open)
  const shown = open || pairing.pending !== null
  const route = pairRoutes(props, shown).find((each) => each.via === via) ?? null
  // A request from before the way was kept could have come from anywhere, so every card shows it.
  const pending =
    pairing.pending !== null && (pairing.pending.via === via || pairing.pending.via === null)
      ? pairing.pending
      : null

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          size="sm"
          isDisabled={route === null}
          onPress={() => {
            run(actions.openPairing)
          }}
        >
          {t('settings.pairADevice')}
        </Button>
        {route === null ? (
          <span className="text-sm text-muted">{t('settings.turnOnRemoteAccessAndSave')}</span>
        ) : null}
      </div>
      {open ? (
        <div className="flex flex-col items-start gap-2">
          <p
            className="rounded-2xl bg-surface-secondary px-4 py-2 font-mono text-2xl tracking-widest"
            aria-label={t('settings.pairingCode')}
          >
            {pairing.code}
          </p>
          <p className="text-sm text-muted">
            {t('settings.expiresIn')} {countdown(pairing.expiresAt, now)}
          </p>
        </div>
      ) : null}
      {shown && route !== null ? <RouteGuide route={route} /> : null}
      {pending === null ? null : <PendingRequest pending={pending} actions={actions} run={run} />}
    </>
  )
}

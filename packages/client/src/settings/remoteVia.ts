import type { RemoteVia } from '@workday/core'
import { t } from '../i18n.js'

export function viaName(via: RemoteVia): string {
  switch (via) {
    case 'cloudflare':
      return t('settings.pairViaCloudflare')
    case 'devTunnel':
      return t('settings.pairViaDevTunnel')
    case 'vpn':
      return t('settings.pairViaVpn')
  }
}

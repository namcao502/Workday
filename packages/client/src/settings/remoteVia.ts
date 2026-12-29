import type { RemoteVia } from '@workmate/core'
import { t } from '../i18n.js'

export function viaName(via: RemoteVia): string {
  switch (via) {
    case 'devTunnel':
      return t('settings.pairViaDevTunnel')
    case 'vpn':
      return t('settings.pairViaVpn')
  }
}

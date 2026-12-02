import type { Season } from '@workday/core'
import { t } from '../i18n.js'

export function seasonName(season: Season): string {
  switch (season) {
    case 'spring':
      return t('settings.spring')
    case 'summer':
      return t('settings.summer')
    case 'autumn':
      return t('settings.autumn')
    case 'winter':
      return t('settings.winter')
    case 'christmas':
      return t('settings.christmas')
    case 'tet':
      return t('settings.tet')
    case 'midautumn':
      return t('settings.midAutumn')
    case 'rain':
      return t('settings.rain')
  }
}

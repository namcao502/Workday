import { nextFestival } from '@workday/core'
import { t } from '../i18n.js'
import { seasonName } from './seasonName.js'

// "23 days to Christmas", "... is tomorrow", "... is today"; null past the lunar tables.
export function festivalCountdown(today: string): string | null {
  const next = nextFestival(today)
  if (next === null) {
    return null
  }
  const name = seasonName(next.festival)
  if (next.days === 0) {
    return t('shell.festivalToday', { name })
  }
  if (next.days === 1) {
    return t('shell.festivalTomorrow', { name })
  }
  return t('shell.festivalIn', { name, days: next.days })
}

import type { AutopilotAction, AutopilotDecision } from '@workday/core'
import { t } from '../i18n.js'

export function actionText(action: AutopilotAction): string {
  return action === 'refreshBehind'
    ? t('autopilot.actionRefreshBehind')
    : t('autopilot.actionRefreshConflict')
}

export function decisionText(decision: AutopilotDecision): string {
  switch (decision) {
    case 'ran':
      return t('autopilot.decisionRan')
    case 'asked':
      return t('autopilot.decisionAsked')
    case 'queued':
      return t('autopilot.decisionQueued')
    case 'approved':
      return t('autopilot.decisionApproved')
    case 'skipped':
      return t('autopilot.decisionSkipped')
    case 'expired':
      return t('autopilot.decisionExpired')
  }
}

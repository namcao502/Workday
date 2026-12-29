import type { AutopilotAction, AutopilotDecision, AutopilotProposal } from '@workmate/core'
import { t } from '../i18n.js'

export function actionText(action: AutopilotAction): string {
  switch (action) {
    case 'refreshBehind':
      return t('autopilot.actionRefreshBehind')
    case 'refreshConflict':
      return t('autopilot.actionRefreshConflict')
    case 'pullBranch':
      return t('autopilot.actionPullBranch')
    case 'pushBranch':
      return t('autopilot.actionPushBranch')
    case 'fixBuild':
      return t('autopilot.actionFixBuild')
    case 'startTicket':
      return t('autopilot.actionStartTicket')
    case 'logDay':
      return t('autopilot.actionLogDay')
  }
}

// What the detail adds for the reader: the worktree's repo folder, or the tickets of a day. A PR link is shown
// as a link by the caller.
export function detailText(proposal: AutopilotProposal): string | null {
  const { action, detail } = proposal
  if (detail === undefined || action === 'fixBuild') {
    return null
  }
  if (action === 'logDay') {
    return detail.split(',').join(', ')
  }
  // ".../Portal-Angular/.claude/worktrees/MDP-1" -> "Portal-Angular"
  const parts = detail.split(/[/\\]+/).filter((part) => part !== '')
  const worktrees = parts.lastIndexOf('worktrees')
  return worktrees >= 2 ? (parts[worktrees - 2] ?? detail) : detail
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
    case 'done':
      return t('autopilot.decisionDone')
    case 'failed':
      return t('autopilot.decisionFailed')
  }
}

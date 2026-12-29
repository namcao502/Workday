import type { TicketStage } from '@workmate/core'
import { t } from '../i18n.js'
import { Tip } from '../ui/Tip.js'

function stageLabel(stage: TicketStage['stage']): string {
  switch (stage) {
    case 'code':
      return t('board.stageCode')
    case 'review':
      return t('board.stageReview')
    case 'dev':
      return t('board.stageDev')
    case 'qc':
      return t('board.stageQc')
    case 'done':
      return t('board.stageDone')
  }
}

function waitsForLabel(waitsFor: NonNullable<TicketStage['waitsFor']>): string {
  switch (waitsFor) {
    case 'you':
      return t('board.waitsForYou')
    case 'reviewer':
      return t('board.waitsForReviewer')
    case 'deploy':
      return t('board.waitsForDeploy')
    case 'qc':
      return t('board.waitsForQc')
  }
}

// "Review, 5 workday(s), waits for the reviewer".
export function stageText({ stage, waitsFor, days }: TicketStage): string {
  return [
    stageLabel(stage),
    days === null ? null : t('board.stageDays', { days: String(days) }),
    waitsFor === null ? null : waitsForLabel(waitsFor),
  ]
    .filter((part) => part !== null)
    .join(', ')
}

const LONG_WAIT_DAYS = 30 // workdays: six weeks in one place

// How long the ticket stands where it is; a long wait is bold. The hint says where, and for whom.
export function WaitedDays({ stage }: { readonly stage: TicketStage }): React.JSX.Element | null {
  if (stage.days === null) {
    return null
  }
  return (
    <Tip content={stageText(stage)}>
      <span
        className={`tabular-nums ${stage.days >= LONG_WAIT_DAYS ? 'font-semibold' : 'text-muted'}`}
      >
        {t('board.daysShort', { days: String(stage.days) })}
      </span>
    </Tip>
  )
}

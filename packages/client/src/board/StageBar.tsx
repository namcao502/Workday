import { TICKET_STAGES, type TicketStage } from '@workday/core'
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

// Code, Review, Dev, QC, Done as one thin bar filled up to where the ticket stands; orange while it waits for you.
export function StageBar({ stage }: { readonly stage: TicketStage }): React.JSX.Element {
  const reached = TICKET_STAGES.indexOf(stage.stage)
  const color = stage.waitsFor === 'you' ? 'bg-warning' : 'bg-info'
  return (
    <Tip content={stageText(stage)}>
      <span className="flex w-24 gap-0.5 py-1" role="img" aria-label={stageText(stage)}>
        {TICKET_STAGES.map((name, index) => (
          <span
            key={name}
            className={`h-1 flex-1 rounded-full ${index <= reached ? color : 'bg-default'}`}
          />
        ))}
      </span>
    </Tip>
  )
}

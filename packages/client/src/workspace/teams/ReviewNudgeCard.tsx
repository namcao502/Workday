import {
  buildReviewNudge,
  resolvePostLead,
  type ReviewNudge,
  type TeamsPerson,
} from '@workmate/core'
import { useSettings } from '../../api/useSettings.js'
import { actionErrorText, useRepoLabels, useWork } from '../../api/useWork.js'
import { useNudged } from '../../board/useNudged.js'
import { t } from '../../i18n.js'
import { TeamsReplyCard } from './TeamsReplyCard.js'

interface ReviewNudgeCardProps {
  readonly ticket: string
  readonly people: readonly TeamsPerson[]
  readonly locked: boolean
  readonly onUse: (nudge: ReviewNudge) => void
  readonly onProblem: (message: string) => void
}

// The ticket's PRs have waited long enough for a review: the reminder to send, until the user says it went out.
export function ReviewNudgeCard({
  ticket,
  people,
  locked,
  onUse,
  onProblem,
}: ReviewNudgeCardProps): React.JSX.Element | null {
  const groups = useWork().data?.groups ?? []
  const leadName = useSettings().data?.config.teams.postLeadName ?? null
  const repoLabels = useRepoLabels()
  const markNudged = useNudged()
  const wait = groups
    .flatMap((group) => group.items)
    .find((item) => item.kind === 'prWaiting' && item.ticketKey === ticket)
  if (wait?.kind !== 'prWaiting') {
    return null
  }
  const nudge = buildReviewNudge(wait, resolvePostLead(people, leadName), repoLabels)
  return (
    <TeamsReplyCard
      title={t('teams.remindReview')}
      html={nudge.html}
      locked={locked}
      testId="teams-review-nudge"
      onUse={() => {
        onUse(nudge)
      }}
      onDone={{
        label: t('board.alreadyReminded'),
        run: () => {
          markNudged([ticket]).catch((error: unknown) => {
            onProblem(actionErrorText(error))
          })
        },
      }}
    />
  )
}

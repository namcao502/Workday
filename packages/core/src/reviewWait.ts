// A ticket whose open PRs only wait for a reviewer: how long, how close to its due date, and the reminder to send.
import type { BoardState } from './board.js'
import {
  isBlocked,
  isDevPrMerged,
  latestPrs,
  repoLabel,
  type PrTracking,
  type TicketPr,
} from './prTracking.js'
import { isWithDeveloper } from './readyToTest.js'
import type { StatusFlow } from './statusFlow.js'
import { replyMention } from './bugReply.js'
import type { TeamsMention, TeamsPerson } from './teams/teamsCompose.js'
import { escapeHtml } from './teams/teamsHtml.js'
import { dueUrgency, type DueUrgency, type Ticket } from './ticket/ticket.js'
import { workdaysAfter, type Holiday } from './timesheet/holidays.js'
import { todayIn } from './zonedDate.js'

export const REVIEW_WAIT_DAYS = 2 // workdays without a review before a reminder, and between two reminders

export interface ReviewWait {
  readonly ticketKey: string
  readonly days: number | null // workdays since its oldest open PR; null until a PR check read when it was opened
  readonly due: DueUrgency
  readonly prs: readonly TicketPr[] // the open ones
}

export interface ReviewWaitInput {
  readonly board: BoardState
  readonly today: string
  readonly timeZone: string
  readonly holidays: readonly Holiday[]
  readonly flow: StatusFlow
  readonly tracking: PrTracking
  readonly repoLabels: Readonly<Record<string, string>>
  readonly nudges: Readonly<Record<string, string>> // ticket -> when the user last reminded the reviewer
  readonly ignoredPrs: Readonly<Record<string, string>> // PRs the user is done with: tracking key -> when
}

// The open PRs, when the next move is the reviewer's: nothing blocks them, no comment is open, dev is not merged yet
// (after that the main PR waits for the release) and Jira does not say the developer is back on it.
function prsInReview(ticket: Ticket, input: ReviewWaitInput): readonly TicketPr[] {
  const { developerStatuses } = input.flow
  const isBackWithMe =
    developerStatuses.length !== 0 && isWithDeveloper(ticket.status, developerStatuses)
  if (isBackWithMe || isDevPrMerged(input.tracking, ticket.key)) {
    return []
  }
  const open = latestPrs(ticket.key, input.tracking, input.repoLabels).filter(
    ({ pr }) => pr.status === 'active',
  )
  return open.some(({ pr }) => isBlocked(pr) || (pr.openThreadCount ?? 0) > 0)
    ? []
    : open.filter(({ key }) => !Object.hasOwn(input.ignoredPrs, key))
}

export function reviewWaits(input: ReviewWaitInput): readonly ReviewWait[] {
  const daysSince = (instant: string): number =>
    workdaysAfter(todayIn(input.timeZone, new Date(instant)), input.today, input.holidays)
  const waits: ReviewWait[] = []
  for (const ticket of Object.values(input.board.inProgress)) {
    const prs = prsInReview(ticket, input)
    if (prs.length === 0) {
      continue
    }
    const opened = prs.flatMap(({ pr }) => pr.createdAt ?? []).sort()[0]
    const days = opened === undefined ? null : daysSince(opened)
    const due = dueUrgency(ticket, input.today)
    const nudgedAt = input.nudges[ticket.key]
    const sinceNudge = nudgedAt === undefined ? null : daysSince(nudgedAt)
    // Close to its due date a ticket is worth a reminder every workday.
    const isDue =
      due === 'none'
        ? (sinceNudge ?? days ?? 0) >= REVIEW_WAIT_DAYS
        : sinceNudge === null || sinceNudge >= 1
    if (isDue) {
      waits.push({ ticketKey: ticket.key, days, due, prs })
    }
  }
  return waits
}

export interface ReviewNudge {
  readonly html: string
  readonly mentions: readonly TeamsMention[]
}

// The reminder for the ticket's Teams thread, in the tone of the QC reply (bugReply.ts); the user edits and sends it.
export function buildReviewNudge(
  wait: ReviewWait,
  lead: TeamsPerson | null,
  repoLabels: Readonly<Record<string, string>>,
): ReviewNudge {
  const mentions = lead === null ? [] : [replyMention(lead)]
  const chip = mentions
    .map((mention) => `<span data-mention="0">${escapeHtml(mention.text)}</span>, `)
    .join('')
  const links = wait.prs.map(({ branch, pr }) => {
    const url = escapeHtml(pr.url)
    const label = escapeHtml(`[${repoLabel(pr.repository, repoLabels)}] ${branch}`)
    return `${label}: <a href="${url}">${url}</a>`
  })
  return {
    html: `<p>${chip}dạ nhờ a review giúp e PR ${escapeHtml(wait.ticketKey)} ạ</p><p>${links.join('<br>')}</p>`,
    mentions,
  }
}

// One plain-text message for several tickets, to paste into any chat.
export function buildNudgeText(
  waits: readonly ReviewWait[],
  repoLabels: Readonly<Record<string, string>>,
): string {
  const blocks = waits.map(({ ticketKey, prs }) =>
    [
      ticketKey,
      ...prs.map(
        ({ branch, pr }) => `[${repoLabel(pr.repository, repoLabels)}] ${branch}: ${pr.url}`,
      ),
    ].join('\n'),
  )
  return ['dạ nhờ a review giúp e các PR này ạ', ...blocks].join('\n\n')
}

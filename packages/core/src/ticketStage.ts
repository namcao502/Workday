// Where a ticket In progress stands between Start and Done, who it waits for and for how long.
import type { DevDeploy } from './devDeploys.js'
import { isBlocked, isDevPrMerged, latestPrs, type PrTracking } from './prTracking.js'
import { isWithDeveloper } from './readyToTest.js'
import { isReturned, type StatusFlow } from './statusFlow.js'
import { isStatusDone, type Ticket } from './ticket/ticket.js'
import { workdaysAfter, type Holiday } from './timesheet/holidays.js'
import { todayIn } from './zonedDate.js'

export const TICKET_STAGES = ['code', 'review', 'dev', 'qc', 'done'] as const
export type TicketStageName = (typeof TICKET_STAGES)[number]
export type StageWaitsFor = 'you' | 'reviewer' | 'deploy' | 'qc'

export interface TicketStage {
  readonly stage: TicketStageName
  readonly waitsFor: StageWaitsFor | null
  // Workdays since its oldest open PR (review) or since dev was merged (dev, qc); null when that is not known.
  readonly days: number | null
}

export interface TicketStageInput {
  readonly today: string
  readonly timeZone: string
  readonly holidays: readonly Holiday[]
  readonly flow: StatusFlow
  readonly tracking: PrTracking
  readonly deploys: Readonly<Record<string, DevDeploy>>
}

// Jira's status first: the configured path is review, the steps between, then Ready to Test. A merge Jira does not
// show yet moves it on; a status off the path is read from the PRs.
function stageName(
  ticket: Ticket,
  input: TicketStageInput,
  hasOpenPr: boolean,
  devMerged: boolean,
): TicketStageName {
  const { flow } = input
  if (isStatusDone(ticket)) {
    return 'done'
  }
  const status = ticket.status?.toLowerCase() ?? ''
  const step = flow.readyToTestPath.findIndex((name) => name.toLowerCase() === status)
  if (step >= 0 && step === flow.readyToTestPath.length - 1) {
    return 'qc'
  }
  if (step > 0 || (step === 0 && devMerged)) {
    return 'dev'
  }
  if (step === 0) {
    return 'review'
  }
  const isWithMe =
    isReturned(ticket.status, flow) ||
    (flow.developerStatuses.length !== 0 && isWithDeveloper(ticket.status, flow.developerStatuses))
  if (isWithMe) {
    return 'code'
  }
  return devMerged ? 'qc' : hasOpenPr ? 'review' : 'code'
}

export function ticketStage(ticket: Ticket, input: TicketStageInput): TicketStage {
  const prs = latestPrs(ticket.key, input.tracking, {})
  const open = prs.filter(({ pr }) => pr.status === 'active')
  const devMerged = isDevPrMerged(input.tracking, ticket.key)
  const stage = stageName(ticket, input, open.length !== 0, devMerged)
  const daysSince = (instant: string | undefined): number | null =>
    instant === undefined
      ? null
      : workdaysAfter(todayIn(input.timeZone, new Date(instant)), input.today, input.holidays)
  const mergedAt = prs
    .filter(({ branch }) => branch === 'dev')
    .flatMap(({ pr }) => pr.mergedAt ?? [])
    .sort()
    .at(-1)
  switch (stage) {
    case 'code':
      return { stage, waitsFor: 'you', days: null }
    case 'review': {
      const isMine = open.some(({ pr }) => isBlocked(pr) || (pr.openThreadCount ?? 0) > 0)
      const opened = open.flatMap(({ pr }) => pr.createdAt ?? []).sort()[0]
      return { stage, waitsFor: isMine ? 'you' : 'reviewer', days: daysSince(opened) }
    }
    case 'dev': {
      const hasFailed = input.deploys[ticket.key]?.state === 'failed'
      return { stage, waitsFor: hasFailed ? 'you' : 'deploy', days: daysSince(mergedAt) }
    }
    case 'qc':
      return { stage, waitsFor: 'qc', days: daysSince(mergedAt) }
    case 'done':
      return { stage, waitsFor: null, days: null }
  }
}

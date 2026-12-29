import {
  behindTargets,
  BUILD_READ_SLACK_MS,
  mergesToWatch,
  newlyBehind,
  shouldNotifyDeploy,
  ticketState,
  type AutopilotAction,
  type AutopilotProposal,
  type BoardState,
  type CommentAlert,
  type DevDeploy,
  type PrReviewRequest,
  type PrTracking,
  type PullRequests,
  type ReadyToTestOutcome,
  type StatusFlow,
  type TicketTracker,
} from '@workmate/core'
import type { EventSink } from '../events.js'
import type { RecordJob } from '../schedules/jobRuns.js'
import type { NoticeInput } from '../notices/noticeService.js'
import { behindNotices, commentsPlace, deployNotice } from './prNotices.js'
import { applyPass, readPrPass, sameDeploy, sameEntries, sameState, type PrPass } from './prPass.js'
import { ReadyToTestWalker } from './readyToTestWalker.js'

export interface PrState {
  readonly tracking: PrTracking
  readonly baselineDone: boolean
  readonly reviews: Readonly<Record<string, PrReviewRequest>> // "<repo>|<id>"
  readonly reviewBaselineDone: boolean
  readonly commentAlerts: Readonly<Record<string, CommentAlert>>
  readonly deploys: Readonly<Record<string, DevDeploy>>
  readonly behind: Readonly<Record<string, number>> // open PRs behind their target: tracking key -> commits
  readonly nudges: Readonly<Record<string, string>> // ticket -> when its reviewer was last reminded
  readonly ignoredPrs: Readonly<Record<string, string>> // open PRs the user is done with: tracking key -> when
}

export interface PrSettings {
  readonly pullRequests: PullRequests | null
  readonly tracker: TicketTracker | null
  readonly flow: StatusFlow
  readonly repoLabels: Readonly<Record<string, string>>
}

export interface PrServiceDeps {
  readonly initialState: PrState
  readonly save: (state: PrState) => Promise<void>
  readonly events: EventSink
  readonly notices: {
    add(input: NoticeInput): Promise<unknown>
    markReadAt(place: string): Promise<void>
  }
  readonly board: { snapshot(): BoardState; refreshTicket(key: string): Promise<void> }
  readonly settings: PrSettings
  readonly now?: () => Date
  readonly recordJob?: RecordJob
  // New comments, for the ticket's Claude to handle (AutoLineRunner).
  readonly onAutoLines?: (lines: readonly AutoLineRequest[]) => void
  // Decides on pr-refresh (conflict, behind target); without it a conflict goes straight to onAutoLines.
  readonly autopilot?: {
    handles(action: AutopilotAction): boolean
    propose(proposals: readonly AutopilotProposal[]): Promise<void>
    minBehind(): number // commits behind that call for a pr-refresh
  }
  readonly logError?: (message: string, error: unknown) => void
}

export interface AutoLineRequest {
  readonly ticketKey: string
  readonly line: string
}

export interface PrCheckRun {
  readonly at: string
  readonly ok: boolean
}

// Branch stats are one request per open PR: read hourly, not on every PR check.
const BEHIND_CHECK_MS = 60 * 60_000

function logToConsole(message: string, error: unknown): void {
  console.error(message, error)
}

export class PrService {
  private current: PrState
  private settings: PrSettings
  private lastRun: PrCheckRun | null = null
  private lastBehindCheck: number | null = null // epoch ms; null = not since start
  private queue: Promise<void> = Promise.resolve()
  private running: { readonly client: PullRequests; readonly done: Promise<void> } | null = null
  private readonly walker: ReadyToTestWalker
  private readonly now: () => Date
  private readonly logError: (message: string, error: unknown) => void

  constructor(private readonly deps: PrServiceDeps) {
    this.current = deps.initialState
    this.settings = deps.settings
    this.now = deps.now ?? (() => new Date())
    this.logError = deps.logError ?? logToConsole
    this.walker = new ReadyToTestWalker({
      settings: () => ({
        tracker: this.settings.tracker,
        path: this.settings.flow.readyToTestPath,
      }),
      notices: deps.notices,
      board: deps.board,
      logError: this.logError,
    })
  }

  configure(settings: PrSettings): void {
    this.settings = settings
  }

  state(): PrState {
    return this.current
  }

  lastCheck(): PrCheckRun | null {
    return this.lastRun
  }

  // A check asked for while one runs on the same client shares it, so Azure DevOps is read once.
  check(): Promise<void> {
    const client = this.settings.pullRequests
    if (client === null) {
      return Promise.resolve()
    }
    if (this.running?.client === client) {
      return this.running.done
    }
    const running = {
      client,
      done: this.runCheck(client).finally(() => {
        if (this.running === running) {
          this.running = null
        }
      }),
    }
    this.running = running
    return running.done
  }

  readyToTest(key: string): Promise<ReadyToTestOutcome> {
    return this.walker.walk(key)
  }

  async markCommentsSeen(key: string): Promise<void> {
    await this.enqueue(async () => {
      if (Object.hasOwn(this.current.commentAlerts, key)) {
        const commentAlerts = Object.fromEntries(
          Object.entries(this.current.commentAlerts).filter(([alertKey]) => alertKey !== key),
        )
        await this.commit({ ...this.current, commentAlerts })
      }
    })
    await this.deps.notices.markReadAt(commentsPlace(key))
  }

  // The user reminded the reviewer: the to-do rests for a while. Tickets no longer In progress are dropped.
  async markNudged(ticketKey: string): Promise<void> {
    await this.enqueue(async () => {
      const { inProgress } = this.deps.board.snapshot()
      const nudges = Object.fromEntries(
        Object.entries({ ...this.current.nudges, [ticketKey]: this.now().toISOString() }).filter(
          ([key]) => Object.hasOwn(inProgress, key),
        ),
      )
      await this.commit({ ...this.current, nudges })
    })
  }

  // Undo of markNudged: the to-do is due again.
  async clearNudge(ticketKey: string): Promise<void> {
    await this.enqueue(async () => {
      const nudges = Object.fromEntries(
        Object.entries(this.current.nudges).filter(([key]) => key !== ticketKey),
      )
      await this.commit({ ...this.current, nudges })
    })
  }

  // The ticket's PRs open now no longer show as left over or waiting for a review; one opened later does. Closed ones are forgotten.
  async ignoreOpenPrs(ticketKey: string): Promise<void> {
    await this.enqueue(async () => {
      const { tracking, ignoredPrs } = this.current
      const isOpen = (key: string): boolean => tracking[key]?.status === 'active'
      const now = this.now().toISOString()
      const added = Object.keys(tracking).filter((key) => key.startsWith(`${ticketKey}|`))
      const all = { ...ignoredPrs, ...Object.fromEntries(added.map((key) => [key, now])) }
      const next = Object.fromEntries(Object.entries(all).filter(([key]) => isOpen(key)))
      await this.commit({ ...this.current, ignoredPrs: next })
    })
  }

  // Undo of ignoreOpenPrs.
  async unignorePrs(ticketKey: string): Promise<void> {
    await this.enqueue(async () => {
      const ignoredPrs = Object.fromEntries(
        Object.entries(this.current.ignoredPrs).filter(([key]) => !key.startsWith(`${ticketKey}|`)),
      )
      await this.commit({ ...this.current, ignoredPrs })
    })
  }

  async hideReview(reviewKey: string): Promise<void> {
    await this.enqueue(async () => {
      const review = this.current.reviews[reviewKey]
      if (review !== undefined && !review.seen) {
        const reviews = { ...this.current.reviews, [reviewKey]: { ...review, seen: true } }
        await this.commit({ ...this.current, reviews })
      }
    })
  }

  // Azure DevOps is read outside the queue; each result is applied to the state current then.
  private async runCheck(client: PullRequests): Promise<void> {
    const startedAt = this.now()
    let ok = false
    try {
      const pass = await readPrPass(
        client,
        this.deps.board.snapshot(),
        this.current.tracking,
        this.logError,
      )
      const requests = await this.readReviews(client)
      const applied = await this.enqueue(() => this.applyPrs(client, pass, requests))
      if (applied === null) {
        return
      }
      this.notifyAll(applied.notices)
      const proposals = [
        ...this.handOver(applied.lines, applied.conflicted),
        ...this.buildFixes(applied.buildFailed),
      ]
      await this.checkDeploys(client)
      proposals.push(...(await this.checkBehind(client)))
      // Every check, even with nothing new: the autopilot also runs what waited for the hourly limit.
      await this.deps.autopilot?.propose(proposals)
      ok = pass.reachable
    } catch (error: unknown) {
      this.logError('PR check failed', error)
    }
    await this.enqueue(() => {
      if (this.settings.pullRequests === client) {
        const endedAt = this.now().toISOString()
        this.lastRun = { at: endedAt, ok }
        this.deps.recordJob?.('prCheck', {
          startedAt: startedAt.toISOString(),
          endedAt,
          ok,
          summary: null,
        })
        this.deps.events.broadcast({ type: 'work.changed' })
      }
    })
  }

  // A failed read keeps the saved list and never fails the PR check.
  private async readReviews(client: PullRequests): Promise<readonly PrReviewRequest[] | null> {
    try {
      return await client.reviewRequests()
    } catch (error: unknown) {
      this.logError('Reading the review requests failed', error)
      return null
    }
  }

  // Null when the client was replaced mid-check.
  private async applyPrs(
    client: PullRequests,
    pass: PrPass,
    requests: readonly PrReviewRequest[] | null,
  ): Promise<ReturnType<typeof applyPass> | null> {
    if (this.settings.pullRequests !== client) {
      return null
    }
    const applied = applyPass(this.current, pass, requests, {
      board: this.deps.board.snapshot(),
      path: this.settings.flow.readyToTestPath,
      repoLabels: this.settings.repoLabels,
      at: this.now().toISOString(),
    })
    await this.commit(applied.state)
    return applied
  }

  // pr-refresh is for a ticket still being worked: a Done ticket's PR waits for its release, a dismissed one is
  // no longer read at all (its tracked PRs would stay active forever).
  private isWorking(ticketKey: string): boolean {
    const board = this.deps.board.snapshot()
    return Object.hasOwn(board.inProgress, ticketKey) || Object.hasOwn(board.new, ticketKey)
  }

  // A failed build of a ticket still worked on: the agent may have its Claude read the log and fix it.
  private buildFixes(
    failed: readonly { readonly ticketKey: string; readonly url: string }[],
  ): AutopilotProposal[] {
    if (this.deps.autopilot?.handles('fixBuild') !== true) {
      return []
    }
    return failed
      .filter(({ ticketKey }) => this.isWorking(ticketKey))
      .map(({ ticketKey, url }) => ({ ticketKey, action: 'fixBuild', detail: url }))
  }

  // Comment lines go to Claude; a conflict goes to the autopilot unless it is off for it.
  private handOver(
    lines: readonly AutoLineRequest[],
    conflicted: readonly string[],
  ): AutopilotProposal[] {
    const { autopilot } = this.deps
    const legacy =
      autopilot === undefined
        ? conflicted.map((ticketKey) => ({ ticketKey, line: `pr-refresh ${ticketKey}` }))
        : []
    const all = [...lines, ...legacy.filter(({ ticketKey }) => this.isWorking(ticketKey))]
    if (all.length !== 0) {
      this.deps.onAutoLines?.(all)
    }
    return autopilot?.handles('refreshConflict') === true
      ? conflicted
          .filter((ticketKey) => this.isWorking(ticketKey))
          .map((ticketKey) => ({ ticketKey, action: 'refreshConflict' }))
      : []
  }

  // One read of the dev pipelines' runs tells which merges reached dev. A failed read keeps the saved states.
  private async checkDeploys(client: PullRequests): Promise<void> {
    try {
      const board = this.deps.board.snapshot()
      const statusByTicket: Record<string, string | null> = {}
      for (const ticket of [...Object.values(board.inProgress), ...Object.values(board.done)]) {
        statusByTicket[ticket.key] = ticket.status
      }
      const now = this.now().toISOString()
      const path = this.settings.flow.readyToTestPath
      const watched = Object.entries(
        mergesToWatch(this.current.tracking, statusByTicket, path, now),
      )
      const firstMerge = Math.min(
        ...watched.flatMap(([, merges]) => merges.map((merge) => Date.parse(merge.mergedAt))),
      )
      const builds =
        watched.length === 0
          ? []
          : await client.devDeployBuilds(new Date(firstMerge - BUILD_READ_SLACK_MS).toISOString())
      const results: { key: string; deploy: DevDeploy; moved: boolean }[] = []
      for (const [key, merges] of watched) {
        const deploy = ticketState(merges, builds, now)
        results.push({ key, deploy, moved: await this.walker.auto(key, deploy) })
      }
      const notices = await this.enqueue(async () => {
        if (this.settings.pullRequests !== client) {
          return []
        }
        const previous = this.current.deploys
        const deploys = Object.fromEntries(results.map(({ key, deploy }) => [key, deploy]))
        await this.commit({
          ...this.current,
          deploys: sameEntries(previous, deploys, sameDeploy) ? previous : deploys,
        })
        return results
          .filter(({ key, deploy }) => shouldNotifyDeploy(previous[key] ?? null, deploy, now))
          .map(({ key, deploy, moved }) => deployNotice(key, deploy, moved))
      })
      this.notifyAll(notices)
    } catch (error: unknown) {
      this.logError('Checking the dev deploys failed', error)
    }
  }

  // Hourly: how far each open PR's source is behind its target. A PR that just fell behind is told once,
  // grouped per ticket, for pr-refresh. A failed read keeps the last count and tells nothing.
  // With the autopilot on for it, the ticket is proposed for pr-refresh instead of told about.
  private async checkBehind(client: PullRequests): Promise<AutopilotProposal[]> {
    const now = this.now().getTime()
    if (this.lastBehindCheck !== null && now - this.lastBehindCheck < BEHIND_CHECK_MS) {
      return []
    }
    this.lastBehindCheck = now
    const targets = behindTargets(this.current.tracking).filter((target) =>
      this.isWorking(target.ticketKey),
    )
    const counts: Record<string, number> = {}
    for (const target of targets) {
      try {
        counts[target.trackingKey] = await client.branchBehind(
          target.repository,
          target.source,
          target.target,
        )
      } catch (error: unknown) {
        this.logError(`Reading how far ${target.source} is behind ${target.target} failed`, error)
      }
    }
    const newly = await this.enqueue(async () => {
      if (this.settings.pullRequests !== client) {
        return []
      }
      const previous = this.current.behind
      // Only open PRs that are behind are kept: absent reads as level.
      const open = new Set(targets.map((target) => target.trackingKey))
      const behind = Object.fromEntries(
        Object.entries({ ...previous, ...counts }).filter(
          ([key, count]) => open.has(key) && count > 0,
        ),
      )
      await this.commit({
        ...this.current,
        behind: sameEntries(previous, behind, (a, b) => a === b) ? previous : behind,
      })
      return newlyBehind(previous, counts)
    })
    if (this.deps.autopilot?.handles('refreshBehind') !== true) {
      this.notifyAll(behindNotices(newly, targets, counts, this.settings.repoLabels))
      return []
    }
    // Every check while far enough behind: the agent keeps it to once a day per ticket. A PR with a conflict
    // already went to the autopilot as one.
    const minBehind = this.deps.autopilot.minBehind()
    const tickets = new Set(
      targets
        .filter(
          (target) =>
            (counts[target.trackingKey] ?? 0) >= minBehind &&
            this.current.tracking[target.trackingKey]?.merge !== 'conflicts',
        )
        .map((target) => target.ticketKey),
    )
    return [...tickets].map((ticketKey) => ({ ticketKey, action: 'refreshBehind' }))
  }

  private notifyAll(notices: readonly NoticeInput[]): void {
    for (const notice of notices) {
      this.deps.notices.add(notice).catch((error: unknown) => {
        this.logError('Adding a PR notice failed', error)
      })
    }
  }

  // Runs after every earlier task; a failed task rejects its own caller but never the chain.
  private enqueue<Result>(task: () => Result | Promise<Result>): Promise<Result> {
    const run = this.queue.then(task)
    this.queue = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  // Saved before it is kept, so a failed save leaves the state as it was.
  private async commit(next: PrState): Promise<void> {
    if (sameState(next, this.current)) {
      return
    }
    await this.deps.save(next)
    this.current = next
    this.deps.events.broadcast({ type: 'work.changed' })
  }
}

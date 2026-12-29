import {
  addTicket,
  applyAssignedPoll,
  applyLiveTickets,
  dismiss,
  dueUrgency,
  etaUrgency,
  isWithDeveloper,
  markDone,
  offPollKeys,
  parseTicketKey,
  reopen,
  restore,
  pollChanges,
  startTicket,
  todayIn,
  type AddTicketResult,
  type BoardAction,
  type BoardRow,
  type BoardSection,
  type BoardState,
  type BoardView,
  type JiraConfig,
  type LastPoll,
  type PollChanges,
  type Ticket,
  type TicketTracker,
} from '@workmate/core'
import type { EventSink } from '../events.js'
import type { RecordJob } from '../schedules/jobRuns.js'

export interface BoardSettings {
  readonly jira: JiraConfig | null
  readonly tracker: TicketTracker | null // null while Jira is not configured or has no token
  readonly timeZone: string
}

export interface BoardServiceDeps {
  readonly initialState: BoardState
  readonly save: (state: BoardState) => Promise<void>
  readonly events: EventSink
  readonly settings: BoardSettings
  readonly now?: () => Date
  readonly recordJob?: RecordJob
  // Runs after a successful poll was applied; not awaited by the poll, a failure is only logged.
  readonly afterPoll?: (tracker: TicketTracker, jira: JiraConfig) => Promise<void>
  // Told what a poll changed, as soon as that step was applied; not awaited by the poll, a failure is only logged.
  readonly onPollChanges?: (changes: PollChanges) => Promise<void>
  readonly logError?: (message: string, error: unknown) => void
}

const ACTIONS: Readonly<Record<BoardAction, (state: BoardState, key: string) => BoardState>> = {
  done: markDone,
  reopen,
  dismiss,
  restore,
}

const SECTIONS: readonly BoardSection[] = ['new', 'inProgress', 'done']

function logToConsole(message: string, error: unknown): void {
  console.error(message, error)
}

export class BoardService {
  private state: BoardState
  private settings: BoardSettings
  private lastPoll: LastPoll | null = null
  private queue: Promise<void> = Promise.resolve()
  private runningPoll: { readonly tracker: TicketTracker; readonly done: Promise<void> } | null =
    null
  private readonly save: (state: BoardState) => Promise<void>
  private readonly events: EventSink
  private readonly now: () => Date
  private readonly recordJob: RecordJob | undefined
  private readonly afterPoll: BoardServiceDeps['afterPoll']
  private readonly onPollChanges: BoardServiceDeps['onPollChanges']
  private readonly logError: (message: string, error: unknown) => void

  constructor(deps: BoardServiceDeps) {
    this.state = deps.initialState
    this.settings = deps.settings
    this.save = deps.save
    this.events = deps.events
    this.now = deps.now ?? (() => new Date())
    this.recordJob = deps.recordJob
    this.afterPoll = deps.afterPoll
    this.onPollChanges = deps.onPollChanges
    this.logError = deps.logError ?? logToConsole
  }

  configure(settings: BoardSettings): void {
    const previous = this.settings
    this.settings = settings
    const changed =
      previous.jira !== settings.jira ||
      previous.tracker !== settings.tracker ||
      previous.timeZone !== settings.timeZone
    if (changed) {
      this.events.broadcast({ type: 'board.changed' })
    }
  }

  isConnected(): boolean {
    return this.settings.tracker !== null
  }

  view(): BoardView {
    const today = todayIn(this.settings.timeZone, this.now())
    const developerStatuses = this.settings.jira?.statusFlow.developerStatuses ?? []
    // A late date is only flagged while the status puts the next move on the developer (not in review or QC).
    const toRow = (ticket: Ticket, section: BoardRow['section']): BoardRow => {
      const flagged = isWithDeveloper(ticket.status, developerStatuses)
      return {
        ticket,
        section,
        dueUrgency: flagged ? dueUrgency(ticket, today) : 'none',
        etaUrgency: flagged ? etaUrgency(ticket, today) : 'none',
        url: this.ticketUrl(ticket.key),
      }
    }
    const listRows = SECTIONS.flatMap((section) =>
      Object.values(this.state[section]).map((ticket) => toRow(ticket, section)),
    )
    const dismissedRows = Object.values(this.state.dismissed).map((entry) =>
      toRow(entry.ticket, 'dismissed'),
    )
    return {
      connected: this.isConnected(),
      lastPoll: this.lastPoll,
      today,
      rows: [...listRows, ...dismissedRows],
    }
  }

  // Every key on the board, dismissed ones included: the user's own tickets for the timesheet checks.
  knownKeys(): ReadonlySet<string> {
    const listKeys = SECTIONS.flatMap((section) => Object.keys(this.state[section]))
    return new Set([...listKeys, ...Object.keys(this.state.dismissed)])
  }

  summaryOf(key: string): string | null {
    for (const section of SECTIONS) {
      const ticket = this.state[section][key]
      if (ticket !== undefined) {
        return ticket.summary
      }
    }
    return this.state.dismissed[key]?.ticket.summary ?? null
  }

  // A poll asked for while one runs on the same tracker shares it, so Jira is called once.
  poll(): Promise<void> {
    const { jira, tracker } = this.settings
    if (jira === null || tracker === null) {
      return Promise.resolve()
    }
    if (this.runningPoll?.tracker === tracker) {
      return this.runningPoll.done
    }
    const running = {
      tracker,
      done: this.runPoll(jira, tracker).finally(() => {
        if (this.runningPoll === running) {
          this.runningPoll = null
        }
      }),
    }
    this.runningPoll = running
    return running.done
  }

  async add(input: string): Promise<AddTicketResult> {
    const { jira, tracker } = this.settings
    if (jira === null || tracker === null) {
      return { ok: false, error: { code: 'notConnected' } }
    }
    const key = parseTicketKey(input, jira.projectKey)
    if (key === null) {
      return { ok: false, error: { code: 'invalidKey' } }
    }
    if (this.isOnBoard(key)) {
      return { ok: false, error: { code: 'alreadyOnBoard', key } }
    }
    let ticket: Ticket | null
    try {
      ticket = await tracker.getTicket(key)
    } catch (error: unknown) {
      this.logError(`Jira lookup of ${key} failed`, error)
      return { ok: false, error: { code: 'jiraUnreachable' } }
    }
    if (ticket === null) {
      return { ok: false, error: { code: 'notFound', key } }
    }
    return this.enqueue(async (): Promise<AddTicketResult> => {
      // The ticket came from a tracker that was replaced or removed while it was fetched.
      if (this.settings.tracker !== tracker) {
        const code = this.settings.tracker === null ? 'notConnected' : 'jiraUnreachable'
        return { ok: false, error: { code } }
      }
      const next = addTicket(this.state, ticket)
      if (next === null) {
        return { ok: false, error: { code: 'alreadyOnBoard', key } }
      }
      await this.commit(next)
      return { ok: true }
    })
  }

  async act(key: string, action: BoardAction): Promise<void> {
    await this.enqueue(() => this.commit(ACTIONS[action](this.state, key)))
  }

  async start(key: string): Promise<void> {
    await this.enqueue(() => this.commit(startTicket(this.state, key)))
  }

  snapshot(): BoardState {
    return this.state
  }

  // Re-reads one ticket after a Jira move; a key off the board changes nothing. Never throws.
  async refreshTicket(key: string): Promise<void> {
    const { tracker } = this.settings
    if (tracker === null) {
      return
    }
    try {
      const ticket = await tracker.getTicket(key)
      if (ticket === null) {
        return
      }
      await this.enqueue(async () => {
        if (this.settings.tracker === tracker && this.isOnBoard(key)) {
          await this.commit(applyLiveTickets(this.state, { [key]: ticket }))
        }
      })
    } catch (error: unknown) {
      this.logError(`Refreshing ${key} failed`, error)
    }
  }

  // The parent a sub-task's worktree is cut from; null for a ticket without one or off the board.
  parentKeyOf(key: string): string | null {
    for (const section of SECTIONS) {
      const ticket = this.state[section][key]
      if (ticket !== undefined) {
        return ticket.parentKey
      }
    }
    return this.state.dismissed[key]?.ticket.parentKey ?? null
  }

  // Each step re-checks the tracker: a result from a Jira replaced mid-poll is dropped.
  private async runPoll(jira: JiraConfig, tracker: TicketTracker): Promise<void> {
    const startedAt = this.now()
    let assigned: Readonly<Record<string, Ticket>>
    try {
      assigned = await tracker.getAssignedTickets()
    } catch (error: unknown) {
      this.logError('Jira assigned query failed; the board is kept as it was', error)
      await this.recordPollIfCurrent(tracker, false, startedAt)
      return
    }
    try {
      // Jira is awaited outside the queue; only applying each result waits in it.
      const offPoll = await this.enqueue(async () => {
        if (this.settings.tracker !== tracker) {
          return null
        }
        const before = this.state
        await this.commit(applyAssignedPoll(this.state, assigned, jira.statusFlow))
        return {
          keys: offPollKeys(this.state, assigned),
          changes: pollChanges(before, this.state, jira.statusFlow),
        }
      })
      if (offPoll === null) {
        return
      }
      this.reportChanges(offPoll.changes)
      const live = await this.fetchLive(tracker, offPoll.keys)
      const applied = await this.enqueue(async () => {
        if (this.settings.tracker !== tracker) {
          return false
        }
        const before = this.state
        await this.commit(applyLiveTickets(this.state, live))
        this.reportChanges(pollChanges(before, this.state, jira.statusFlow))
        this.recordPoll(true, startedAt)
        return true
      })
      if (applied) {
        this.startAfterPoll(tracker, jira)
      }
    } catch (error: unknown) {
      this.logError('Saving the polled board failed', error)
      await this.recordPollIfCurrent(tracker, false, startedAt)
    }
  }

  private reportChanges(changes: PollChanges): void {
    if (
      this.onPollChanges === undefined ||
      (changes.newTickets.length === 0 &&
        changes.reopened.length === 0 &&
        changes.returned.length === 0 &&
        changes.finished.length === 0)
    ) {
      return
    }
    this.onPollChanges(changes).catch((error: unknown) => {
      this.logError('Reacting to the poll changes failed', error)
    })
  }

  private startAfterPoll(tracker: TicketTracker, jira: JiraConfig): void {
    if (this.afterPoll === undefined) {
      return
    }
    try {
      this.afterPoll(tracker, jira).catch((error: unknown) => {
        this.logError('The ticket update check failed', error)
      })
    } catch (error: unknown) {
      this.logError('The ticket update check failed', error)
    }
  }

  private recordPollIfCurrent(tracker: TicketTracker, ok: boolean, startedAt: Date): Promise<void> {
    return this.enqueue(() => {
      if (this.settings.tracker === tracker) {
        this.recordPoll(ok, startedAt)
      }
    })
  }

  // A key that fails is skipped (and logged) so one bad ticket does not stop the rest.
  private async fetchLive(
    tracker: TicketTracker,
    keys: readonly string[],
  ): Promise<Readonly<Record<string, Ticket>>> {
    const results = await Promise.allSettled(keys.map((key) => tracker.getTicket(key)))
    const live: Record<string, Ticket> = {}
    results.forEach((result, index) => {
      if (result.status === 'rejected') {
        this.logError(
          `Jira lookup of ${keys[index] ?? ''} failed; skipped this poll`,
          result.reason,
        )
      } else if (result.value !== null) {
        live[result.value.key] = result.value
      }
    })
    return live
  }

  private recordPoll(ok: boolean, startedAt: Date): void {
    const endedAt = this.now().toISOString()
    this.lastPoll = {
      at: endedAt,
      ok,
      error: ok ? null : { code: 'pollFailed' },
    }
    this.recordJob?.('jiraPoll', {
      startedAt: startedAt.toISOString(),
      endedAt,
      ok,
      summary: null,
    })
    this.events.broadcast({ type: 'board.changed' })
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

  // Same object = nothing changed. Saved before it is kept, so a failed save leaves the board as it was.
  private async commit(next: BoardState): Promise<void> {
    if (next === this.state) {
      return
    }
    await this.save(next)
    this.state = next
    this.events.broadcast({ type: 'board.changed' })
  }

  private isOnBoard(key: string): boolean {
    return (
      SECTIONS.some((section) => Object.hasOwn(this.state[section], key)) ||
      Object.hasOwn(this.state.dismissed, key)
    )
  }

  private ticketUrl(key: string): string {
    const { jira, tracker } = this.settings
    if (tracker !== null) {
      return tracker.ticketUrl(key)
    }
    return jira === null ? '' : `${jira.baseUrl.replace(/\/+$/, '')}/browse/${key}`
  }
}

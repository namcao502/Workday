// Runs the autopilot ("Agent" in the UI): git/branch actions proposed by the PR check, run at once, queued
// under the hourly limit or asked about. State changes go through one serial chain, saved before swapped in.
import {
  approveAutopilotRequest,
  autopilotView,
  proposeAutopilotAction,
  recordAutopilotOutcome,
  skipAutopilotRequest,
  tickAutopilot,
  type AutopilotAction,
  type AutopilotConfig,
  type AutopilotProposal,
  type AutopilotRequest,
  type AutopilotState,
  type AutopilotView,
} from '@workmate/core'
import type { EventSink } from '../events.js'
import type { NoticeInput } from '../notices/noticeService.js'

export type AutopilotRunResult = 'done' | 'failed' | 'handed'

export interface AutopilotServiceDeps {
  readonly initialState: AutopilotState
  readonly save: (state: AutopilotState) => Promise<void>
  readonly events: EventSink
  readonly notices: {
    add(input: NoticeInput): Promise<unknown>
    markReadAt(place: string): Promise<void>
  }
  readonly now: () => Date
  readonly config: () => AutopilotConfig
  // Whether a waiting request still applies (its ticket is still worked); one that does not is dropped.
  readonly isCurrent?: (proposal: AutopilotProposal) => boolean
  readonly workTime?: () => boolean // now inside work hours; without it, always
  // Must be asked even in auto: its ticket's tab is closed, and running it would open a worktree.
  readonly mustAsk?: (proposal: AutopilotProposal) => boolean
  // handed: the ticket's Claude does it, and settle() tells how it ended once its turn is over.
  readonly run: (proposal: AutopilotProposal) => Promise<AutopilotRunResult>
  readonly logError: (message: string, error: unknown) => void
}

const ASKED_MANY_PLACE = 'autopilot:asked'

// Approving or skipping a request reads the notice that asked about it.
function askedPlace(id: number): string {
  return `autopilot:${String(id)}`
}

function ranNotice({ ticketKey, action }: AutopilotProposal): NoticeInput {
  return {
    topic: 'pr',
    tone: 'info',
    event: { type: 'autopilotRan', key: ticketKey, action },
    target: { kind: 'autopilot' },
    place: null,
  }
}

function failedNotice({ ticketKey, action }: AutopilotProposal): NoticeInput {
  return {
    topic: 'pr',
    tone: 'error',
    event: { type: 'autopilotFailed', key: ticketKey, action },
    target: { kind: 'autopilot' },
    place: null,
  }
}

function askedNotice(request: AutopilotRequest): NoticeInput {
  return {
    topic: 'pr',
    tone: 'info',
    event: { type: 'autopilotAsked', key: request.ticketKey, action: request.action },
    target: { kind: 'autopilot' },
    place: askedPlace(request.id),
  }
}

// One notice per run or ask, or one for the lot when several came at once (the dialog lists them).
function batchNotices(
  runs: readonly AutopilotProposal[],
  asked: readonly AutopilotRequest[],
): NoticeInput[] {
  const many = (
    type: 'autopilotRanMany' | 'autopilotAskedMany',
    items: readonly AutopilotProposal[],
  ): NoticeInput => ({
    topic: 'pr',
    tone: 'info',
    event: { type, keys: [...new Set(items.map((item) => item.ticketKey))] },
    target: { kind: 'autopilot' },
    place: type === 'autopilotAskedMany' ? ASKED_MANY_PLACE : null,
  })
  return [
    ...(runs.length > 1 ? [many('autopilotRanMany', runs)] : runs.map(ranNotice)),
    ...(asked.length > 1 ? [many('autopilotAskedMany', asked)] : asked.map(askedNotice)),
  ]
}

export class AutopilotService {
  private state: AutopilotState
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private readonly deps: AutopilotServiceDeps) {
    this.state = deps.initialState
  }

  view(): AutopilotView {
    return autopilotView(this.state)
  }

  // An action set to off stays with the caller (the PR check then only tells, as before).
  handles(action: AutopilotAction): boolean {
    const config = this.deps.config()
    return config.enabled && config.modes[action] !== 'off'
  }

  // Also the periodic tick: expires old requests and runs queued ones before taking the new proposals.
  propose(proposals: readonly AutopilotProposal[]): Promise<void> {
    return this.enqueue(async () => {
      const config = this.deps.config()
      const now = this.deps.now()
      const context = {
        workTime: this.deps.workTime?.() ?? true,
        mustAsk: this.deps.mustAsk ?? ((): boolean => false),
      }
      const ticked = tickAutopilot(this.state, config, now, this.deps.isCurrent, context.workTime)
      let next = ticked.state
      const runs = [...ticked.runs]
      const asked: AutopilotRequest[] = []
      for (const proposal of proposals) {
        const result = proposeAutopilotAction(next, proposal, config, now, context)
        next = result.state
        runs.push(...(result.run === null ? [] : [result.run]))
        asked.push(...(result.asked === null ? [] : [result.asked]))
      }
      await this.commit(next)
      for (const run of runs) {
        this.execute(run)
      }
      this.notify(batchNotices(runs, asked))
    })
  }

  approve(id: number): Promise<boolean> {
    return this.enqueue(async () => {
      const { state, run } = approveAutopilotRequest(this.state, id, this.deps.now())
      if (run === null) {
        return false
      }
      await this.commit(state)
      this.execute(run)
      this.read(id)
      return true
    })
  }

  skip(id: number): Promise<boolean> {
    return this.enqueue(async () => {
      const state = skipAutopilotRequest(this.state, id, this.deps.now())
      if (state === this.state) {
        return false
      }
      await this.commit(state)
      this.read(id)
      return true
    })
  }

  // Logs how a run ended; a failure is told, since nothing else would show it.
  settle(proposal: AutopilotProposal, outcome: 'done' | 'failed'): Promise<void> {
    return this.enqueue(async () => {
      await this.commit(recordAutopilotOutcome(this.state, proposal, outcome, this.deps.now()))
      if (outcome === 'failed') {
        this.notify([failedNotice(proposal)])
      }
    })
  }

  // Outside the serial chain: a pull or a Start may take a while, and the next decision need not wait for it.
  private execute(proposal: AutopilotProposal): void {
    this.deps
      .run(proposal)
      .catch((error: unknown) => {
        this.deps.logError(`The agent's ${proposal.action} for ${proposal.ticketKey} failed`, error)
        return 'failed' as const
      })
      .then((result) => (result === 'handed' ? undefined : this.settle(proposal, result)))
      .catch((error: unknown) => {
        this.deps.logError('Logging an agent outcome failed', error)
      })
  }

  private async commit(next: AutopilotState): Promise<void> {
    if (next === this.state) {
      return
    }
    await this.deps.save(next)
    this.state = next
    this.deps.events.broadcast({ type: 'autopilot.changed' })
  }

  private notify(inputs: readonly NoticeInput[]): void {
    for (const input of inputs) {
      this.deps.notices.add(input).catch((error: unknown) => {
        this.deps.logError('Adding an agent notice failed', error)
      })
    }
  }

  // The grouped ask notice is read once nothing it listed waits any more.
  private read(id: number): void {
    const places = [askedPlace(id)]
    if (!this.state.requests.some((request) => request.status === 'asked')) {
      places.push(ASKED_MANY_PLACE)
    }
    for (const place of places) {
      this.deps.notices.markReadAt(place).catch((error: unknown) => {
        this.deps.logError('Reading an agent notice failed', error)
      })
    }
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work)
    this.queue = run.catch(() => undefined)
    return run
  }
}

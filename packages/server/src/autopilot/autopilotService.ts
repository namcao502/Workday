// Runs the autopilot ("Agent" in the UI): git/branch actions proposed by the PR check, run at once, queued
// under the hourly limit or asked about. State changes go through one serial chain, saved before swapped in.
import {
  approveAutopilotRequest,
  autopilotView,
  proposeAutopilotAction,
  skipAutopilotRequest,
  tickAutopilot,
  type AutopilotAction,
  type AutopilotConfig,
  type AutopilotProposal,
  type AutopilotRequest,
  type AutopilotState,
  type AutopilotView,
} from '@workday/core'
import type { EventSink } from '../events.js'
import type { NoticeInput } from '../notices/noticeService.js'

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
  readonly run: (proposal: AutopilotProposal) => void // hands the action to the ticket's Claude
  readonly logError: (message: string, error: unknown) => void
}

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

function askedNotice(request: AutopilotRequest): NoticeInput {
  return {
    topic: 'pr',
    tone: 'info',
    event: { type: 'autopilotAsked', key: request.ticketKey, action: request.action },
    target: { kind: 'autopilot' },
    place: askedPlace(request.id),
  }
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
    return this.deps.config().modes[action] !== 'off'
  }

  // Also the periodic tick: expires old requests and runs queued ones before taking the new proposals.
  propose(proposals: readonly AutopilotProposal[]): Promise<void> {
    return this.enqueue(async () => {
      const config = this.deps.config()
      const now = this.deps.now()
      const ticked = tickAutopilot(this.state, config, now)
      let next = ticked.state
      const runs = [...ticked.runs]
      const asked: AutopilotRequest[] = []
      for (const proposal of proposals) {
        const result = proposeAutopilotAction(next, proposal, config, now)
        next = result.state
        runs.push(...(result.run === null ? [] : [result.run]))
        asked.push(...(result.asked === null ? [] : [result.asked]))
      }
      await this.commit(next)
      for (const run of runs) {
        this.deps.run(run)
      }
      this.notify([...runs.map(ranNotice), ...asked.map(askedNotice)])
    })
  }

  approve(id: number): Promise<boolean> {
    return this.enqueue(async () => {
      const { state, run } = approveAutopilotRequest(this.state, id, this.deps.now())
      if (run === null) {
        return false
      }
      await this.commit(state)
      this.deps.run(run)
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

  private read(id: number): void {
    this.deps.notices.markReadAt(askedPlace(id)).catch((error: unknown) => {
      this.deps.logError('Reading an agent notice failed', error)
    })
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work)
    this.queue = run.catch(() => undefined)
    return run
  }
}

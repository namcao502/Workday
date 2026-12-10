import { statSync } from 'node:fs'
import {
  toChatRequest,
  toDecision,
  waitOfRequests,
  type AbortSignalLike,
  type AgentDecision,
  type AgentEvent,
  type AgentMode,
  type AgentSessionHandle,
  type AgentCatalog,
  type AgentImage,
  type AgentRewind,
  type AgentUsage,
  type BackgroundTask,
  type AgentToolCall,
  type ChatAnswer,
  type ChatRequest,
  type ClaudeAgent,
} from '@workday/core'
import { analysisDecision } from './analysisToolPolicy.js'
import { WorkspaceStartError } from './workspaceStartError.js'

export interface SessionDirectory {
  readonly path: string
  readonly fallback: string | null // null: a missing path is an error (a ticket's worktree)
}

export function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

export interface AgentSessionDeps {
  readonly name: string
  readonly agent: ClaudeAgent
  readonly directory: () => SessionDirectory // may throw WorkspaceStartError
  readonly resumeId: (cwd: string) => string | null // saved id whose transcript still exists
  readonly continueLatest: (cwd: string) => boolean // main ticket session with transcripts in the folder
  readonly mode: () => AgentMode // config default for a new process
  readonly onChange: () => void
  readonly onAttention: () => void // running / working / finished / wait changed
  readonly onCatalog?: (catalog: AgentCatalog) => void // the service keeps the last one for idle sessions
  readonly onSessionId: (cwd: string, sessionId: string) => void
}

export interface AgentSessionState {
  readonly running: boolean
  readonly working: boolean
  readonly finished: boolean // a turn ended since the user last looked
  readonly quiet: boolean // that turn only ran prompts the app sent by itself, so nobody needs telling
  readonly background: readonly string[] // live background tasks, which can outlast the turn that started them
  readonly stopHooks: number // Stop hooks running after the reply
  readonly mode: AgentMode
  readonly model: string | null
  readonly usage: AgentUsage | null
  readonly catalog: AgentCatalog | null
  readonly sessionId: string | null
  readonly cwd: string | null
  readonly requests: readonly ChatRequest[]
}

interface PendingRequest {
  readonly request: ChatRequest
  readonly call: AgentToolCall
  readonly resolve: (decision: AgentDecision) => void
}

type Progress = Pick<AgentSessionState, 'running' | 'working' | 'finished' | 'quiet'>

const SESSION_ENDED: AgentDecision = { kind: 'deny', message: 'Session ended.' }
const CANCELLED: AgentDecision = { kind: 'deny', message: 'Cancelled.' }
// After the last background task ends, how long to wait for the turn in which Claude reads its result.
export const BACKGROUND_SETTLE_MS = 15_000
// Modes that run a tool with no question; a quiet prompt carries other people's text, so it is not sent in them.
const UNGUARDED_MODES: ReadonlySet<AgentMode> = new Set(['bypassPermissions', 'acceptEdits'])

// One Claude process per tab, started lazily by the first prompt and restarted after it exits.
export class AgentSession {
  readonly name: string
  private handle: AgentSessionHandle | null = null
  private progress: Progress = { running: false, working: false, finished: false, quiet: false }
  private runningMode: AgentMode = 'default'
  private nextMode: AgentMode | null = null // set while stopped, used by the next start
  private guardedFrom: AgentMode | null = null // the mode a quiet prompt switched away from, put back at the turn end
  private model: string | null = null
  private usage: AgentUsage | null = null
  private catalog: AgentCatalog | null = null
  private nextModel: string | null = null // set while stopped, used by the next start
  private turns = 0 // prompts sent whose turn has not ended; a prompt sent mid-turn queues behind it
  private loud = false // a prompt of the user is among those turns
  private sessionId: string | null = null
  private cwd: string | null = null
  private pending: readonly PendingRequest[] = []
  private background: readonly BackgroundTask[] = []
  // A prompted turn ended while background tasks ran: the finish is told once they and their report-back turn are done.
  private owed = false
  private stopHooks: ReadonlySet<string> = new Set()
  private settleTimer: ReturnType<typeof setTimeout> | null = null
  private disposed = false

  constructor(private readonly deps: AgentSessionDeps) {
    this.name = deps.name
  }

  get state(): AgentSessionState {
    return {
      ...this.progress,
      background: this.background.map((task) => task.description),
      stopHooks: this.stopHooks.size,
      mode: this.handle === null ? (this.nextMode ?? this.deps.mode()) : this.runningMode,
      model: this.model,
      usage: this.usage,
      catalog: this.catalog,
      sessionId: this.sessionId,
      cwd: this.cwd,
      requests: this.pending.map((item) => item.request),
    }
  }

  // quiet: the app sent it by itself (a Teams analysis), so its finish raises no notice.
  send(text: string, images: readonly AgentImage[] = [], quiet = false): void {
    if (this.disposed) {
      throw new WorkspaceStartError('sessionNotFound')
    }
    const handle = this.handle ?? this.start()
    this.turns += 1
    this.loud = this.loud || !quiet
    this.owed = false
    this.clearSettle()
    this.update({ running: true, working: true, finished: false })
    if (quiet && UNGUARDED_MODES.has(this.runningMode)) {
      void this.sendGuarded(handle, text, images)
    } else {
      handle.send(text, images)
    }
  }

  // A Teams analysis could carry an injected instruction: it runs in default mode, where every tool call
  // beyond a plain read reaches onToolCall and the analysis policy decides it.
  private async sendGuarded(
    handle: AgentSessionHandle,
    text: string,
    images: readonly AgentImage[],
  ): Promise<void> {
    const from = this.runningMode
    try {
      await handle.setMode('default')
    } catch {
      // Never sent unguarded: the turn is dropped, so the analysis reports failed and may run again.
      if (handle === this.handle) {
        this.turns = Math.max(0, this.turns - 1)
        if (this.turns === 0) {
          this.update({ working: false })
        }
      }
      return
    }
    if (handle !== this.handle) {
      return
    }
    this.guardedFrom ??= from
    this.runningMode = 'default'
    this.deps.onChange()
    handle.send(text, images)
  }

  answer(requestId: string, answer: ChatAnswer): 'ok' | 'notFound' | 'invalid' {
    const item = this.pending.find((candidate) => candidate.request.id === requestId)
    if (item === undefined) {
      return 'notFound'
    }
    const decision = toDecision(item.request, item.call, answer)
    if (decision === null) {
      return 'invalid'
    }
    this.settle(requestId, decision)
    return 'ok'
  }

  // Ends every background task; each one's end arrives as a new task list.
  async stopBackground(): Promise<void> {
    const handle = this.handle
    if (handle === null) {
      return
    }
    await Promise.all(this.background.map((task) => handle.stopTask(task.id)))
  }

  async interrupt(): Promise<void> {
    await this.handle?.interrupt()
  }

  async setMode(mode: AgentMode): Promise<void> {
    this.guardedFrom = null // the user's pick wins over putting the guarded mode back
    const handle = this.handle
    if (handle === null) {
      this.nextMode = mode
      this.deps.onChange()
      return
    }
    await handle.setMode(mode)
    if (handle === this.handle) {
      this.runningMode = mode
      this.deps.onChange()
    }
  }

  // A rewind needs the live process and no turn running; otherwise it is refused with a reason.
  async rewind(messageId: string, dryRun: boolean): Promise<AgentRewind> {
    const refuse = (error: string): AgentRewind => ({
      canRewind: false,
      error,
      files: 0,
      insertions: 0,
      deletions: 0,
    })
    if (this.handle === null) {
      return refuse('notRunning')
    }
    if (this.progress.working) {
      return refuse('working')
    }
    try {
      return await this.handle.rewind(messageId, dryRun)
    } catch (error: unknown) {
      return refuse(error instanceof Error ? error.message : 'failed')
    }
  }

  async setModel(model: string): Promise<void> {
    const handle = this.handle
    if (handle === null) {
      this.nextModel = model
      this.model = model
      this.deps.onChange()
      return
    }
    await handle.setModel(model)
    if (handle === this.handle) {
      this.model = model
      this.deps.onChange()
    }
  }

  seen(): void {
    this.update({ finished: false })
  }

  dispose(): void {
    this.disposed = true
    const handle = this.handle
    this.handle = null
    handle?.close()
    this.end()
  }

  private start(): AgentSessionHandle {
    const { path, fallback } = this.deps.directory()
    let cwd = path
    if (!isDirectory(path)) {
      if (fallback === null) {
        throw new WorkspaceStartError('worktreeMissing')
      }
      cwd = fallback
    }
    const resume = this.deps.resumeId(cwd)
    const mode = this.nextMode ?? this.deps.mode()
    let handle: AgentSessionHandle | null = null
    // Calls from a handle replaced by a restart (or disposed) are ignored.
    const isCurrent = (): boolean => handle !== null && handle === this.handle
    handle = this.deps.agent.start({
      cwd,
      mode,
      resume,
      continueLatest: resume === null && this.deps.continueLatest(cwd),
      model: this.nextModel,
      onEvent: (event) => {
        if (isCurrent()) {
          this.onEvent(cwd, event)
        }
      },
      onToolCall: (call, signal) =>
        isCurrent() ? this.onToolCall(call, signal) : Promise.resolve(SESSION_ENDED),
    })
    this.handle = handle
    this.runningMode = mode
    this.nextMode = null
    this.cwd = cwd
    return handle
  }

  private onEvent(cwd: string, event: AgentEvent): void {
    switch (event.type) {
      case 'init':
        this.sessionId = event.sessionId
        this.model = event.model
        this.runningMode = event.mode
        this.deps.onSessionId(cwd, event.sessionId)
        this.deps.onChange()
        void this.refreshUsage()
        void this.refreshCatalog()
        return
      case 'mode':
        this.runningMode = event.mode
        this.deps.onChange()
        return
      case 'message':
        // Claude is reading a finished background task's result: its turn end tells the finish.
        this.clearSettle()
        this.deps.onChange()
        return
      case 'turnEnded': {
        // A turn nobody prompted (a background task reporting back) is not the user's turn to take.
        const prompted = this.turns !== 0
        // The SDK's own count wins: a prompt sent mid-turn may be folded into this turn and get no result of its own.
        this.turns = event.queued ?? Math.max(0, this.turns - 1)
        this.stopHooks = new Set() // the turn ends after its Stop hooks; a lost response must not keep one
        if (this.turns === 0) {
          // Also a turn Claude started by itself: its busy event set working.
          this.update({ working: false })
          if (prompted && this.guardedFrom !== null) {
            // A failed switch leaves the session in default mode, the safe side; the next start uses the config mode.
            void this.setMode(this.guardedFrom).catch(() => undefined)
          }
        }
        if (this.turns === 0 && (prompted || this.owed)) {
          if (this.background.length === 0) {
            this.finishTurn()
          } else {
            this.owed = true // a subagent still works for this prompt: not the user's turn yet
          }
        }
        this.deps.onChange()
        void this.refreshUsage()
        return
      }
      case 'busy':
        if (this.turns === 0) {
          // A turn nobody prompted (a finished background task reporting back) still shows as work.
          if (event.busy) {
            this.clearSettle()
          }
          this.update({ working: event.busy })
          this.deps.onChange()
        }
        return
      case 'stopHook': {
        const others = [...this.stopHooks].filter((id) => id !== event.id)
        this.stopHooks = new Set(event.running ? [...others, event.id] : others)
        this.deps.onChange()
        return
      }
      case 'backgroundTasks':
        this.background = event.tasks
        if (this.owed && this.turns === 0 && event.tasks.length === 0) {
          this.startSettle()
        }
        this.deps.onChange()
        return
      case 'exited':
        this.handle = null
        // A restart keeps the mode the user last chose, not the config default.
        this.nextMode = this.guardedFrom ?? this.runningMode
        this.guardedFrom = null
        this.nextModel = this.model
        this.end()
        return
    }
  }

  private async refreshCatalog(): Promise<void> {
    const handle = this.handle
    if (handle === null) {
      return
    }
    try {
      const catalog = await handle.catalog()
      if (handle === this.handle) {
        this.catalog = catalog
        this.deps.onCatalog?.(catalog)
        this.deps.onChange()
      }
    } catch {
      // The picker and the slash menu just stay empty.
    }
  }

  // A failed reading keeps the last one; the status line is a convenience, not worth an error.
  private async refreshUsage(): Promise<void> {
    const handle = this.handle
    if (handle === null) {
      return
    }
    try {
      const usage = await handle.usage()
      if (handle === this.handle) {
        this.usage = usage
        this.deps.onChange()
      }
    } catch {
      // see above
    }
  }

  private onToolCall(call: AgentToolCall, signal: AbortSignalLike): Promise<AgentDecision> {
    if (signal.aborted) {
      return Promise.resolve(CANCELLED)
    }
    // A guarded turn only the app prompted has nobody to ask: it decides by itself, reads only.
    if (this.guardedFrom !== null && !this.loud) {
      return Promise.resolve(analysisDecision(call))
    }
    return new Promise((resolve) => {
      const item: PendingRequest = { request: toChatRequest(call), call, resolve }
      this.update({}, [...this.pending, item])
      this.deps.onChange()
      signal.addEventListener(
        'abort',
        () => {
          this.settle(call.id, CANCELLED)
        },
        { once: true },
      )
    })
  }

  private settle(requestId: string, decision: AgentDecision): void {
    const item = this.pending.find((candidate) => candidate.request.id === requestId)
    if (item === undefined) {
      return
    }
    this.update(
      {},
      this.pending.filter((candidate) => candidate !== item),
    )
    item.resolve(decision)
    this.deps.onChange()
  }

  private finishTurn(): void {
    this.clearSettle()
    this.owed = false
    this.update({ working: false, finished: true, quiet: !this.loud })
    this.loud = false
  }

  // A finished background task usually wakes Claude to report; with no word from it, the work is done.
  private startSettle(): void {
    this.clearSettle()
    this.settleTimer = setTimeout(() => {
      this.settleTimer = null
      if (this.owed && this.turns === 0 && this.background.length === 0) {
        this.finishTurn()
        this.deps.onChange()
      }
    }, BACKGROUND_SETTLE_MS)
  }

  private clearSettle(): void {
    if (this.settleTimer !== null) {
      clearTimeout(this.settleTimer)
      this.settleTimer = null
    }
  }

  // The process is gone: every open request is denied so no SDK call is left hanging.
  private end(): void {
    const pending = this.pending
    this.turns = 0
    this.loud = false
    this.owed = false
    this.clearSettle()
    this.stopHooks = new Set()
    // The SDK's task list is per process: a new process starts with none until it reports.
    this.background = []
    this.update({ running: false, working: false }, [])
    for (const item of pending) {
      item.resolve(SESSION_ENDED)
    }
    if (pending.length !== 0) {
      this.deps.onChange()
    }
  }

  private update(
    progress: Partial<Progress>,
    pending: readonly PendingRequest[] = this.pending,
  ): void {
    const before = this.attentionKey()
    this.progress = { ...this.progress, ...progress }
    this.pending = pending
    if (this.attentionKey() !== before) {
      this.deps.onAttention()
    }
  }

  private attentionKey(): string {
    const { running, working, finished, quiet } = this.progress
    const wait = waitOfRequests(this.pending.map((item) => item.request))
    return JSON.stringify([running, working, finished, quiet, wait])
  }
}

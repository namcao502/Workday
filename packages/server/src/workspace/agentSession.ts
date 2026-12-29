import { randomUUID } from 'node:crypto'
import { statSync } from 'node:fs'
import {
  newestOfModel,
  toChatRequest,
  toDecision,
  firstPermission,
  waitOfRequests,
  type AbortSignalLike,
  type AgentDecision,
  type AgentEffort,
  type AgentEvent,
  type AgentMode,
  type AgentSessionHandle,
  type AgentCatalog,
  type AgentImage,
  type AgentRewind,
  type AgentUsage,
  type BackgroundTask,
  type AgentToolCall,
  type AsideTurn,
  type ChatAnswer,
  type ChatRequest,
  type ClaudeAgent,
  type WaitingPrompt,
} from '@workmate/core'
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
  readonly savedModel?: (cwd: string) => string | null // what the chat to resume last ran on
  readonly mode: () => AgentMode // config default for a new process
  readonly effort?: () => AgentEffort | null // picked for this session, read at each start
  // Installs the version the API asks for; false when it could not. Absent: a refused turn just ends.
  readonly updateClaude?: ((version: string) => Promise<boolean>) | undefined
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
  readonly updatingTo: string | null // the Claude Code version being installed before the session goes on
  readonly mode: AgentMode
  readonly model: string | null
  readonly usage: AgentUsage | null
  readonly catalog: AgentCatalog | null
  readonly sessionId: string | null
  readonly cwd: string | null
  readonly requests: readonly ChatRequest[]
  readonly waiting: readonly WaitingPrompt[]
  readonly cutAt: string | null // the prompt taken back: it and what followed no longer show
}

// A prompt taken back to be asked again.
export interface SessionCut {
  readonly promptId: string
  readonly sessionId: string
  readonly keepTo: string | null // null: nothing to keep, the next prompt starts a new chat
}

interface PendingRequest {
  readonly request: ChatRequest
  readonly call: AgentToolCall
  readonly resolve: (decision: AgentDecision) => void
}

interface Prompt {
  readonly text: string
  readonly images: readonly AgentImage[]
  readonly quiet: boolean
}

// Sent while Claude worked. Held here until the turn ends, or already with Claude Code, which reads it at the next step.
interface Waiting extends Prompt {
  readonly id: string
  readonly held: boolean
}

// A Claude Code update in progress: the refused process, and what the user did meanwhile.
interface Update {
  readonly version: string
  readonly refused: AgentSessionHandle
  readonly quiet: boolean // the refused turn was only the app's
  readonly stopped: boolean // the user pressed Stop: do not go on with the refused prompt
  readonly prompts: readonly Prompt[] // sent during the update
}

type Progress = Pick<AgentSessionState, 'running' | 'working' | 'finished' | 'quiet'>

const SESSION_ENDED: AgentDecision = { kind: 'deny', message: 'Session ended.' }
const CANCELLED: AgentDecision = { kind: 'deny', message: 'Cancelled.' }
// After the last background task ends, how long to wait for the turn in which Claude reads its result.
export const BACKGROUND_SETTLE_MS = 15_000
// The refused prompt is already in the transcript, maybe with half its work done, so it is not sent again.
export const CONTINUE_AFTER_UPDATE =
  'Claude Code was updated after the API refused the old version. Continue with my last request.'

// One Claude process per tab, started lazily by the first prompt and restarted after it exits.
export class AgentSession {
  readonly name: string
  private handle: AgentSessionHandle | null = null
  private progress: Progress = { running: false, working: false, finished: false, quiet: false }
  private runningMode: AgentMode = 'default'
  private nextMode: AgentMode | null = null // set while stopped, used by the next start
  private model: string | null = null
  private usage: AgentUsage | null = null
  private catalog: AgentCatalog | null = null
  private nextModel: string | null = null // set while stopped, used by the next start
  private turns = 0 // prompts sent whose turn has not ended; a prompt sent mid-turn queues behind it
  private loud = false // a prompt of the user is among those turns
  private cut: SessionCut | null = null // until the next turn wrote its prompt in place of the old one
  private sessionId: string | null = null
  private cwd: string | null = null
  private pending: readonly PendingRequest[] = []
  private background: readonly BackgroundTask[] = []
  // A prompted turn ended while background tasks ran: the finish is told once they and their report-back turn are done.
  private owed = false
  private stopHooks: ReadonlySet<string> = new Set()
  private waiting: readonly Waiting[] = []
  private stopped = false // the user pressed Stop: held prompts stay until the next one is sent
  private sendNext: string | null = null // the held prompt this turn was cut short for
  private settleTimer: ReturnType<typeof setTimeout> | null = null
  private disposed = false
  private updateRun: Update | null = null
  private updatedTo: string | null = null // refused again right after this update: updating does not help

  constructor(private readonly deps: AgentSessionDeps) {
    this.name = deps.name
  }

  get state(): AgentSessionState {
    return {
      ...this.progress,
      background: this.background.map((task) => task.description),
      stopHooks: this.stopHooks.size,
      updatingTo: this.updateRun?.version ?? null,
      mode: this.handle === null ? (this.nextMode ?? this.deps.mode()) : this.runningMode,
      model: this.model,
      usage: this.usage,
      catalog: this.catalog,
      sessionId: this.sessionId,
      cwd: this.cwd,
      requests: this.pending.map((item) => item.request),
      waiting: this.waiting.map(({ id, text, images, held }) => ({
        id,
        text,
        images: images.length,
        held,
      })),
      cutAt: this.cut?.promptId ?? null,
    }
  }

  // quiet: the app sent it by itself (a Teams analysis), so its finish raises no notice.
  send(text: string, images: readonly AgentImage[] = [], quiet = false): void {
    if (this.disposed) {
      throw new WorkspaceStartError('sessionNotFound')
    }
    if (this.updateRun !== null) {
      const prompts = [...this.updateRun.prompts, { text, images, quiet }]
      this.updateRun = { ...this.updateRun, prompts }
      return
    }
    const id = randomUUID()
    const midTurn = this.progress.working && !quiet
    this.deliver(id, { text, images, quiet })
    if (midTurn) {
      this.waiting = [...this.waiting, { id, text, images, quiet, held: false }]
      this.deps.onChange()
    }
  }

  // Starts Claude when it is stopped, so a chat of yesterday can be asked too. Null: no answer.
  async askAside(question: string, history: readonly AsideTurn[]): Promise<string | null> {
    if (this.disposed) {
      throw new WorkspaceStartError('sessionNotFound')
    }
    if (this.updateRun !== null) {
      return null // its process is being replaced
    }
    const handle = this.handle ?? this.start()
    this.update({ running: true })
    return handle.askAside(question, history)
  }

  private deliver(id: string, { text, images, quiet }: Prompt): void {
    const handle = this.handle ?? this.start()
    this.stopped = false
    this.turns += 1
    this.loud = this.loud || !quiet
    this.owed = false
    this.clearSettle()
    this.update({ running: true, working: true, finished: false })
    // quiet only silences the finish notice: a Teams analysis runs in the session's mode like any prompt.
    handle.send(text, images, id)
  }

  // For the end of the turn; with none running it goes at once.
  sendLater(text: string, images: readonly AgentImage[] = []): void {
    if (!this.progress.working || this.updateRun !== null) {
      this.send(text, images)
      return
    }
    this.waiting = [...this.waiting, { id: randomUUID(), text, images, quiet: false, held: true }]
    this.deps.onChange()
  }

  // Null when Claude has read it already.
  async takeBack(id: string): Promise<Prompt | null> {
    const item = this.waiting.find((candidate) => candidate.id === id)
    if (item === undefined || (!item.held && (await this.handle?.takeBack(id)) !== true)) {
      return null
    }
    if (!item.held && this.turns > 1) {
      this.turns -= 1
    }
    this.dropWaiting(id)
    return item
  }

  // A prompt on its way to the next step waits for the end of the turn instead.
  async hold(id: string): Promise<boolean> {
    const prompt = await this.takeBack(id)
    if (prompt === null) {
      return false
    }
    this.sendLater(prompt.text, prompt.images)
    return true
  }

  // Cuts the turn short and goes on with this prompt.
  async sendNow(id: string): Promise<boolean> {
    const prompt = await this.takeBack(id)
    if (prompt === null) {
      return false
    }
    if (!this.progress.working) {
      this.send(prompt.text, prompt.images)
      return true
    }
    this.waiting = [{ ...prompt, id, held: true }, ...this.waiting]
    this.sendNext = id
    this.deps.onChange()
    await this.handle?.interrupt()
    return true
  }

  private dropWaiting(id: string): void {
    const left = this.waiting.filter((item) => item.id !== id)
    if (left.length !== this.waiting.length) {
      this.waiting = left
      this.deps.onChange()
    }
  }

  // The turn is over: the next held prompt goes, unless the user stopped it. False when there is none to send.
  private sendHeld(ok: boolean): boolean {
    const wanted = this.waiting.find((item) => item.id === this.sendNext)
    this.sendNext = null
    const next =
      wanted ?? (ok && !this.stopped ? this.waiting.find((item) => item.held) : undefined)
    if (next === undefined) {
      return false
    }
    this.waiting = this.waiting.filter((item) => item !== next)
    // A new id: Claude Code ignores a prompt whose id was taken back before.
    this.deliver(randomUUID(), next)
    return true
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
    if (this.updateRun !== null) {
      this.updateRun = { ...this.updateRun, stopped: true }
      return
    }
    this.stopped = true
    await this.handle?.interrupt()
  }

  async setMode(mode: AgentMode): Promise<void> {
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

  // Takes a prompt back: the process ends, and the next one resumes the chat from before that prompt.
  // False while a turn or a background task runs, which ending the process would kill.
  cutChat(cut: SessionCut): boolean {
    if (this.progress.working || this.background.length !== 0) {
      return false
    }
    const handle = this.handle
    if (handle !== null) {
      this.handle = null
      this.nextMode = this.runningMode
      this.nextModel = this.model
      handle.close()
      this.end()
    }
    this.cut = cut
    this.update({ finished: false })
    this.deps.onChange()
    return true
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

  // A stopped session takes it at its next start, from deps.effort.
  async setEffort(effort: AgentEffort): Promise<void> {
    await this.handle?.setEffort(effort)
  }

  seen(): void {
    this.update({ finished: false })
  }

  dispose(): void {
    this.disposed = true
    const handle = this.handle
    this.handle = null
    handle?.close()
    this.updateRun?.refused.close()
    this.updateRun = null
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
    const cut = this.cut
    const resume =
      cut === null ? this.deps.resumeId(cwd) : cut.keepTo === null ? null : cut.sessionId
    const mode = this.nextMode ?? this.deps.mode()
    // Claude Code resumes a chat on the exact model it last used, so an old chat would never reach a newer one.
    const model = this.nextModel ?? this.deps.savedModel?.(cwd) ?? null
    let handle: AgentSessionHandle | null = null
    // Calls from a handle replaced by a restart (or disposed) are ignored.
    const isCurrent = (): boolean => handle !== null && handle === this.handle
    handle = this.deps.agent.start({
      cwd,
      mode,
      resume,
      resumeAt: cut?.keepTo ?? null,
      continueLatest: cut === null && resume === null && this.deps.continueLatest(cwd),
      model: model === null ? null : newestOfModel(model),
      effort: this.deps.effort?.() ?? null,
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
      case 'promptTaken':
        this.dropWaiting(event.id)
        return
      case 'message':
        // Claude is reading a finished background task's result: its turn end tells the finish.
        this.clearSettle()
        this.deps.onChange()
        return
      case 'turnEnded': {
        this.cut = null
        // A turn nobody prompted (a background task reporting back) is not the user's turn to take.
        const prompted = this.turns !== 0
        // The SDK's own count wins: a prompt sent mid-turn may be folded into this turn and get no result of its own.
        this.turns = event.queued ?? Math.max(0, this.turns - 1)
        if (this.turns === 0) {
          this.waiting = this.waiting.filter((item) => item.held) // Claude has read the others
        }
        // Prompts still queued are refused too and land in the transcript first, so wait for the last one.
        if (this.turns === 0 && this.startUpdate(event.requiredVersion)) {
          return
        }
        this.stopHooks = new Set() // the turn ends after its Stop hooks; a lost response must not keep one
        // A prompt the turn was cut short for goes even when others are queued before it.
        if ((this.turns === 0 || this.sendNext !== null) && this.sendHeld(event.ok)) {
          this.deps.onChange()
          void this.refreshUsage()
          return
        }
        if (this.turns === 0) {
          // Also a turn Claude started by itself: its busy event set working.
          this.update({ working: false })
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
        this.nextMode = this.runningMode
        this.nextModel = this.model
        this.end()
        return
    }
  }

  // True when the turn was refused for its version and an update now runs in its place.
  private startUpdate(version: string | undefined): boolean {
    const updateClaude = this.deps.updateClaude
    const refused = this.handle
    if (version === undefined) {
      this.updatedTo = null
      return false
    }
    if (updateClaude === undefined || refused === null || version === this.updatedTo) {
      return false
    }
    const quiet = !this.loud
    this.handle = null
    this.nextMode = this.runningMode
    this.nextModel = this.model
    this.end()
    this.updateRun = { version, refused, quiet, stopped: false, prompts: [] }
    this.update({ running: true, working: true })
    this.deps.onChange()
    void updateClaude(version)
      .catch(() => false)
      .then((updated) => {
        this.finishUpdate(updated)
      })
    return true
  }

  // Goes on in a new process, which resumes the chat with the installed version.
  private finishUpdate(updated: boolean): void {
    const run = this.updateRun
    if (run === null) {
      return // disposed meanwhile
    }
    this.updateRun = null
    run.refused.close()
    this.updatedTo = updated ? run.version : null
    const goOn: readonly Prompt[] =
      updated && !run.stopped ? [{ text: CONTINUE_AFTER_UPDATE, images: [], quiet: run.quiet }] : []
    this.update({ running: false })
    try {
      for (const prompt of [...goOn, ...run.prompts]) {
        this.send(prompt.text, prompt.images, prompt.quiet)
      }
    } catch {
      // The folder went away meanwhile: nothing runs, so the turn ends below.
    }
    if (this.handle === null) {
      this.loud = !run.quiet
      this.finishTurn()
    }
    this.deps.onChange()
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
    // What Claude had not read stays, to be sent, edited or removed by the user.
    this.waiting = this.waiting.map((item) => ({ ...item, held: true }))
    this.sendNext = null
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
    const requests = this.pending.map((item) => item.request)
    const first = firstPermission(requests)?.id ?? null
    return JSON.stringify([running, working, finished, quiet, waitOfRequests(requests), first])
  }
}

export type AgentMode = 'default' | 'acceptEdits' | 'plan' | 'bypassPermissions'

// How much Claude thinks before it answers, from quick to thorough.
export const AGENT_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
export type AgentEffort = (typeof AGENT_EFFORTS)[number]

export function isAgentEffort(value: unknown): value is AgentEffort {
  return AGENT_EFFORTS.some((effort) => effort === value)
}

export interface AgentToolCall {
  readonly id: string // unique per request, made by the adapter
  readonly toolName: string
  readonly input: Readonly<Record<string, unknown>>
  readonly canAlwaysAllow: boolean // the SDK sent permission suggestions
}

export type AgentDecision =
  | {
      readonly kind: 'allow'
      readonly updatedInput?: Readonly<Record<string, unknown>>
      readonly always?: boolean
    }
  | { readonly kind: 'deny'; readonly message: string }

export interface BackgroundTask {
  readonly id: string // the SDK's task id, which stopTask takes
  readonly description: string
}

export type AgentEvent =
  | {
      readonly type: 'init'
      readonly sessionId: string
      readonly model: string
      readonly mode: AgentMode
    }
  | { readonly type: 'promptTaken'; readonly id: string } // Claude read a prompt sent while it worked
  | { readonly type: 'message' } // something was written to the transcript
  | { readonly type: 'mode'; readonly mode: AgentMode }
  // queued: prompts the SDK still holds; sends merged into the ended turn are not counted. Absent on older CLIs.
  // requiredVersion: the API refused this Claude Code version and named the one to use.
  | {
      readonly type: 'turnEnded'
      readonly ok: boolean
      readonly queued?: number | undefined
      readonly requiredVersion?: string
    }
  | { readonly type: 'exited'; readonly error: string | null }
  // Every live background task (a subagent, a shell), replacing the last list; ambient ones left out.
  | { readonly type: 'backgroundTasks'; readonly tasks: readonly BackgroundTask[] }
  // A Stop hook started or ended; they run after the reply and the turn ends only once they are done.
  | { readonly type: 'stopHook'; readonly id: string; readonly running: boolean }
  // Claude Code's own run state: busy from the start of any turn (also one it starts by itself) until idle.
  | { readonly type: 'busy'; readonly busy: boolean }

// The part of AbortSignal the port uses; core builds without DOM or Node types.
export interface AbortSignalLike {
  readonly aborted: boolean
  addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void
}

export interface AgentStartOptions {
  readonly cwd: string
  readonly mode: AgentMode
  readonly resume: string | null // session id
  readonly resumeAt?: string | null // with resume: only up to this transcript line; what followed is dropped
  readonly continueLatest: boolean
  readonly model: string | null // chosen while stopped; null keeps Claude's default
  readonly effort: AgentEffort | null // null keeps what the user's Claude Code settings say
  readonly onEvent: (event: AgentEvent) => void
  // Resolves when the user answers; the adapter denies open calls on close.
  // `signal` aborts when the SDK drops the call.
  readonly onToolCall: (call: AgentToolCall, signal: AbortSignalLike) => Promise<AgentDecision>
}

export interface UsageWindow {
  readonly percent: number // 0-100 of the window used
  readonly resetsAt: string | null // ISO 8601
}

// What the status line under the chat shows: the context window and the plan usage.
export interface AgentUsage {
  readonly contextPercent: number | null
  readonly usage: UsageWindow | null // the plan's weekly window, what the terminal calls Usage
}

export interface AgentModel {
  readonly value: string // what setModel takes
  readonly label: string
  readonly description: string
  readonly resolved: string | null // the full id `value` stands for, which a session reports as its model
  readonly efforts: readonly AgentEffort[] // the levels it takes; empty when it has none
}

export interface AgentCommand {
  readonly name: string // without the leading slash
  readonly description: string
  readonly hint: string // argument hint, e.g. "<file>"; empty when none
  readonly builtin: boolean // Claude Code's own, not the user's or a plugin's
}

// What a live session offers: the models to switch to and the slash commands to type.
export interface AgentCatalog {
  readonly models: readonly AgentModel[]
  readonly commands: readonly AgentCommand[]
}

export type AgentImageType = 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'

export interface AgentImage {
  readonly mediaType: AgentImageType
  readonly data: string // base64
}

// A file rewind, or the preview of one (dryRun).
export interface AgentRewind {
  readonly canRewind: boolean
  readonly error: string | null
  readonly files: number
  readonly insertions: number
  readonly deletions: number
}

export const MAX_ASIDE_TURNS = 20

// A question asked beside the chat, with its answer. Claude keeps neither, so the next one brings them along.
export interface AsideTurn {
  readonly question: string
  readonly response: string
}

export interface AgentSessionHandle {
  // id: a uuid for the prompt, for takeBack and its promptTaken event.
  send(text: string, images?: readonly AgentImage[], id?: string): void
  takeBack(id: string): Promise<boolean> // false: Claude has read it already
  usage(): Promise<AgentUsage>
  catalog(): Promise<AgentCatalog>
  setModel(model: string): Promise<void>
  setEffort(effort: AgentEffort): Promise<void> // from the next message on
  // Puts the files back to how they were when the user message with this id was sent.
  rewind(messageId: string, dryRun: boolean): Promise<AgentRewind>
  // Answered from the chat so far, with no tools, also while a turn runs; nothing of it enters the chat.
  // Null: no answer came.
  askAside(question: string, history: readonly AsideTurn[]): Promise<string | null>
  interrupt(): Promise<void>
  stopTask(taskId: string): Promise<void> // ends one background task (a subagent, a shell)
  setMode(mode: AgentMode): Promise<void>
  close(): void
}

export interface ClaudeAgent {
  start(options: AgentStartOptions): AgentSessionHandle
}

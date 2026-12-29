import { randomUUID } from 'node:crypto'
import {
  query,
  type CanUseTool,
  type PermissionMode,
  type PermissionResult,
  type PermissionUpdate,
  type SDKMessage,
  type SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk'
import { isAgentEffort, requiredClaudeVersion } from '@workmate/core'
import type {
  AgentDecision,
  AgentEvent,
  AgentMode,
  AgentSessionHandle,
  AgentCatalog,
  AgentImage,
  AgentRewind,
  AgentUsage,
  AsideTurn,
  UsageWindow,
  AgentStartOptions,
  ClaudeAgent,
} from '@workmate/core'

export interface SdkAgentDeps {
  readonly executable: () => string // pathToClaudeCodeExecutable, read at each start
  readonly env: () => Readonly<Record<string, string>>
  readonly logError: (message: string, error: unknown) => void
  readonly additionalDirectories: readonly string[] // read with no question in default mode (Teams task files)
}

interface PromptQueue {
  readonly push: (text: string, images: readonly AgentImage[], id: string) => void
  readonly end: () => void
  readonly messages: AsyncIterable<SDKUserMessage>
}

const AGENT_MODES: ReadonlySet<string> = new Set([
  'default',
  'acceptEdits',
  'plan',
  'bypassPermissions',
])
const SESSION_ENDED: AgentDecision = { kind: 'deny', message: 'Session ended.' }

function isAgentMode(mode: PermissionMode): mode is AgentMode {
  return AGENT_MODES.has(mode)
}

function toAgentMode(mode: PermissionMode): AgentMode | null {
  return isAgentMode(mode) ? mode : null
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

// Prompts sent before the SDK first pulls wait in the buffer, each yielded exactly once.
type PromptContent = SDKUserMessage['message']['content']

// Plain text stays a string; images go first, each as a base64 block, with the text after them.
function promptContent(text: string, images: readonly AgentImage[]): PromptContent {
  if (images.length === 0) {
    return text
  }
  const blocks = images.map((image) => ({
    type: 'image' as const,
    source: { type: 'base64' as const, media_type: image.mediaType, data: image.data },
  }))
  return text === '' ? blocks : [...blocks, { type: 'text' as const, text }]
}

function createPromptQueue(): PromptQueue {
  let buffer: readonly SDKUserMessage[] = []
  let ended = false
  let wake: (() => void) | null = null
  const notify = (): void => {
    const resolve = wake
    wake = null
    resolve?.()
  }
  async function* generate(): AsyncGenerator<SDKUserMessage, void> {
    for (;;) {
      const [next, ...rest] = buffer
      if (next !== undefined) {
        buffer = rest
        yield next
      } else if (ended) {
        return
      } else {
        await new Promise<void>((resolve) => {
          wake = resolve
        })
      }
    }
  }
  return {
    push: (text, images, id) => {
      const message: SDKUserMessage = {
        type: 'user',
        message: { role: 'user', content: promptContent(text, images) },
        parent_tool_use_id: null,
        // Our own id: the transcript line carries it, and a file rewind goes back to it.
        uuid: id as ReturnType<typeof randomUUID>,
        session_id: '',
      }
      buffer = [...buffer, message]
      notify()
    },
    end: () => {
      ended = true
      notify()
    },
    messages: generate(),
  }
}

export function toEvent(message: SDKMessage, startMode: AgentMode): AgentEvent | null {
  if (message.type === 'system' && message.subtype === 'init') {
    const mode = toAgentMode(message.permissionMode) ?? startMode
    return { type: 'init', sessionId: message.session_id, model: message.model, mode }
  }
  if (
    message.type === 'system' &&
    message.subtype === 'status' &&
    message.permissionMode !== undefined
  ) {
    const mode = toAgentMode(message.permissionMode)
    return mode === null ? null : { type: 'mode', mode }
  }
  if (message.type === 'system' && message.subtype === 'background_tasks_changed') {
    // A level signal: the full list each time. Ambient tasks (watchers) are not activity.
    const tasks = message.tasks.filter((task) => task.ambient !== true)
    return {
      type: 'backgroundTasks',
      tasks: tasks.map((task) => ({ id: task.task_id, description: task.description })),
    }
  }
  if (
    message.type === 'system' &&
    (message.subtype === 'hook_started' || message.subtype === 'hook_response')
  ) {
    // Only Stop hooks outlast the reply; a tool's hooks run inside its own row, and are not chat changes.
    return message.hook_event === 'Stop'
      ? { type: 'stopHook', id: message.hook_id, running: message.subtype === 'hook_started' }
      : null
  }
  if (message.type === 'system' && message.subtype === 'session_state_changed') {
    // requires_action: waiting on a permission or a question, still inside the turn.
    return { type: 'busy', busy: message.state !== 'idle' }
  }
  if (message.type === 'result') {
    const requiredVersion =
      message.subtype === 'success'
        ? requiredClaudeVersion(message.api_error_status, message.result)
        : null
    return {
      type: 'turnEnded',
      ok: message.subtype === 'success',
      queued: message.queued_turn_count,
      ...(requiredVersion === null ? {} : { requiredVersion }),
    }
  }
  if (message.type === 'user' || message.type === 'assistant' || message.type === 'system') {
    return { type: 'message' }
  }
  return null
}

// Two things Claude Code does that the SDK's types leave out: it reports what became of each prompt by its uuid,
// and drops one it has not read yet. Both are checked for, so a version without them only loses the taking back.
function takenPrompt(message: object): string | null {
  const { type, command_uuid: id, state } = message as Readonly<Record<string, unknown>>
  return type === 'command_lifecycle' && typeof id === 'string' && state !== 'queued' ? id : null
}

async function cancelPrompt(session: object, id: string): Promise<boolean> {
  const { cancelAsyncMessage: cancel } = session as {
    readonly cancelAsyncMessage?: (this: object, id: string) => Promise<unknown>
  }
  if (typeof cancel !== 'function') {
    return false
  }
  // It fails when the process has ended meanwhile; the session then keeps the prompt.
  return (await cancel.call(session, id).catch(() => false)) === true
}

// Claude Code's /btw. In the SDK but not in its types, so it is checked for and its answer read with care.
async function askSideQuestion(
  session: object,
  question: string,
  history: readonly AsideTurn[],
): Promise<string | null> {
  const { askSideQuestion: ask } = session as {
    readonly askSideQuestion?: (
      this: object,
      question: string,
      options: { readonly history: readonly AsideTurn[] },
    ) => Promise<unknown>
  }
  if (typeof ask !== 'function') {
    return null
  }
  const answer = await ask.call(session, question, { history })
  if (typeof answer !== 'object' || answer === null) {
    return null
  }
  const { response } = answer as Readonly<Record<string, unknown>>
  return typeof response === 'string' && response.trim() !== '' ? response : null
}

interface RawWindow {
  readonly utilization: number | null
  readonly resets_at: string | null
}

function toWindow(raw: RawWindow | null | undefined): UsageWindow | null {
  return raw === null || raw === undefined || raw.utilization === null
    ? null
    : { percent: raw.utilization, resetsAt: raw.resets_at }
}

function toPermissionResult(
  decision: AgentDecision,
  input: Record<string, unknown>,
  suggestions: PermissionUpdate[] | undefined,
): PermissionResult {
  if (decision.kind === 'deny') {
    return { behavior: 'deny', message: decision.message }
  }
  // The SDK requires the input on allow, so an unchanged call echoes it back.
  const updatedInput = { ...(decision.updatedInput ?? input) }
  if (decision.always === true && suggestions !== undefined) {
    return { behavior: 'allow', updatedInput, updatedPermissions: suggestions }
  }
  return { behavior: 'allow', updatedInput }
}

function start(deps: SdkAgentDeps, options: AgentStartOptions): AgentSessionHandle {
  const prompts = createPromptQueue()
  // Settles every SDK permission call still open once the session closes or exits.
  let endSession: (decision: AgentDecision) => void = () => undefined
  const ended = new Promise<AgentDecision>((resolve) => {
    endSession = resolve
  })
  let closed = false

  const canUseTool: CanUseTool = async (toolName, input, { signal, suggestions }) => {
    const call = {
      id: randomUUID(),
      toolName,
      input,
      canAlwaysAllow: suggestions !== undefined && suggestions.length !== 0,
    }
    const decision = await Promise.race([options.onToolCall(call, signal), ended])
    return toPermissionResult(decision, input, suggestions)
  }

  const session = query({
    prompt: prompts.messages,
    options: {
      cwd: options.cwd,
      additionalDirectories: [...deps.additionalDirectories],
      permissionMode: options.mode,
      allowDangerouslySkipPermissions: options.mode === 'bypassPermissions',
      pathToClaudeCodeExecutable: deps.executable(),
      // Session state events say when Claude works on a turn it started by itself (a background task reporting).
      env: { ...deps.env(), CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS: '1' },
      settingSources: ['user', 'project', 'local'],
      ...(options.resume === null ? {} : { resume: options.resume }),
      ...(options.resume === null || options.resumeAt == null
        ? {}
        : { resumeSessionAt: options.resumeAt }),
      continue: options.continueLatest,
      enableFileCheckpointing: true,
      includeHookEvents: true, // tells when the Stop hooks still run after the reply
      ...(options.model === null ? {} : { model: options.model }),
      ...(options.effort === null ? {} : { effort: options.effort }),
      canUseTool,
      stderr: (data) => {
        deps.logError('Claude stderr', data)
      },
    },
  })

  const run = async (): Promise<void> => {
    let error: string | null = null
    try {
      for await (const message of session) {
        const taken = takenPrompt(message)
        if (taken !== null) {
          options.onEvent({ type: 'promptTaken', id: taken })
          continue
        }
        const event = toEvent(message, options.mode)
        if (event !== null) {
          options.onEvent(event)
        }
      }
    } catch (caught: unknown) {
      if (!closed) {
        deps.logError('Claude session failed', caught)
        error = errorMessage(caught)
      }
    } finally {
      prompts.end()
      endSession(SESSION_ENDED)
    }
    options.onEvent({ type: 'exited', error })
  }
  void run()

  return {
    send: (text, images = [], id = randomUUID()) => {
      prompts.push(text, images, id)
    },
    takeBack: (id) => cancelPrompt(session, id),
    askAside: (question, history) => askSideQuestion(session, question, history),
    stopTask: async (taskId) => {
      await session.stopTask(taskId)
    },
    interrupt: async () => {
      await session.interrupt()
    },
    usage: async () => {
      const [context, plan] = await Promise.all([
        session.getContextUsage({ detail: 'summary' }),
        session.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true }),
      ])
      const usage: AgentUsage = {
        contextPercent: context.percentage,
        usage: toWindow(plan.rate_limits?.seven_day),
      }
      return usage
    },
    catalog: async () => {
      const [models, commands] = await Promise.all([
        session.supportedModels(),
        session.supportedCommands(),
      ])
      const catalog: AgentCatalog = {
        models: models.map((model) => ({
          value: model.value,
          label: model.displayName,
          description: model.description,
          resolved: model.resolvedModel ?? null,
          efforts: (model.supportedEffortLevels ?? []).filter(isAgentEffort),
        })),
        commands: commands.map((command) => ({
          name: command.name,
          description: command.description,
          hint: command.argumentHint,
          builtin: command.builtin === true,
        })),
      }
      return catalog
    },
    setModel: async (model) => {
      await session.setModel(model)
    },
    setEffort: async (effort) => {
      await session.applyFlagSettings({ effortLevel: effort })
    },
    rewind: async (messageId, dryRun) => {
      const result = await session.rewindFiles(messageId, { dryRun })
      const rewind: AgentRewind = {
        canRewind: result.canRewind,
        error: result.error ?? null,
        files: result.filesChanged?.length ?? 0,
        insertions: result.insertions ?? 0,
        deletions: result.deletions ?? 0,
      }
      return rewind
    },
    setMode: async (mode) => {
      await session.setPermissionMode(mode)
    },
    close: () => {
      closed = true
      prompts.end()
      endSession(SESSION_ENDED)
      session.close()
    },
  }
}

export function createSdkAgent(deps: SdkAgentDeps): ClaudeAgent {
  return { start: (options) => start(deps, options) }
}

import { join } from 'node:path'
import {
  addSession,
  addTerminal,
  closeSession,
  closeTab,
  isAcceptedPath,
  moveTab,
  openTicket,
  firstPermission,
  waitOfRequests,
  type ChatPage,
  type ChatRequest,
  worktreeKeyOf,
  type AgentCatalog,
  type AgentEffort,
  type AgentImage,
  type AgentRewind,
  type AsideTurn,
  type ChatCut,
  chatCutPoint,
  type AgentMode,
  type ChatAnswer,
  type ChatView,
  type ClaudeAgent,
  type OpenOutcome,
  type SessionView,
  type StartOutcome,
  type WaitReason,
  type WorkspaceConfig,
  type WorkspaceTab,
  type WorkspaceView,
  type PastChat,
  transcriptImage,
  type TranscriptImage,
} from '@workmate/core'
import type { EventSink } from '../events.js'
import type { PromptOutcome } from '../teams/teamsHandOff.js'
import { AgentSession, isDirectory, type SessionDirectory } from './agentSession.js'
import { readChat, readEarlierChat } from './chatReader.js'
import { buildFileGroups, type FileGroup } from './fileGroups.js'
import {
  folderHasTranscripts,
  latestTranscriptId,
  isGuid,
  projectFolder,
  transcriptExists,
} from './launchEnvironment.js'
import { explorerCommand, openInVsCode, spawnEditor, type SpawnEditor } from './openInEditor.js'
import { createTitleReader, listPastChats } from './pastChats.js'
import { TicketLauncher, type TicketLauncherDeps } from './ticketLauncher.js'
import { readTranscriptLineAt, readTranscriptLinesAsync } from './transcriptReader.js'
import { WorkspaceStartError, type WorkspaceStartCode } from './workspaceStartError.js'
import { MAX_RECENT_FOLDERS, type WorkspaceState } from './workspaceStore.js'
// Every chat session starts with permissions bypassed; the user chose that over a per-session mode picker.
const START_MODE: AgentMode = 'bypassPermissions'
// Claude's prompt cache lives an hour; past that a new prompt reloads the whole conversation.
const WARM_CACHE_MS = 60 * 60_000

export interface WorkspaceServiceDeps {
  readonly config: WorkspaceConfig
  readonly initialState: WorkspaceState
  readonly save: (state: WorkspaceState) => Promise<void>
  readonly events: EventSink
  readonly agent: ClaudeAgent
  readonly spawnEditor?: SpawnEditor // tests pass a fake; VS Code is never launched there
  readonly homeDir: string // ~/.claude/projects lives under it
  readonly platform?: 'win32' | 'other'
  readonly environment?: Readonly<Record<string, string | undefined>>
  readonly logError?: (message: string, error: unknown) => void
  // A session just got a new wait (different from its last one); onSeen: the user looked at a session.
  // quiet: a finish of turns the app alone prompted, which needs no notice. request: the tool to allow first; the
  // next one in line is a new wait, so its notice replaces the answered one.
  readonly onWait?: (
    session: string,
    tab: WorkspaceTab,
    wait: WaitReason,
    quiet: boolean,
    request: ChatRequest | null,
  ) => void
  readonly onSeen?: (session: string) => void
  readonly now?: () => Date
  readonly initialCatalog?: AgentCatalog | null // of an earlier run: models and commands show before Claude starts
  readonly saveCatalog?: (catalog: AgentCatalog) => void
  readonly updateClaude?: (version: string) => Promise<boolean> // see AgentSessionDeps
  readonly board: TicketLauncherDeps['board']
  readonly timesheet: TicketLauncherDeps['timesheet']
  readonly createWorktree: TicketLauncherDeps['createWorktree']
  readonly pending: TicketLauncherDeps['pending']
}

// mainSession: the first session of a tab closes only with its tab.
export type WorkspaceOutcome = 'ok' | 'notFound' | 'mainSession'

export type AsideOutcome =
  | { readonly ok: true; readonly answer: string }
  | { readonly ok: false; readonly code: 'asideFailed' | WorkspaceStartCode }
export type AskAgainOutcome = 'ok' | 'notFound' | 'cannotAskAgain' | 'claudeWorking'
export type ResumeOutcome = 'ok' | 'notFound' | 'chatNotFound' | 'claudeWorking'

// sessionNotFound: the tab closed while the prompt was on its way.
export interface TakenPrompt {
  readonly text: string
  readonly images: readonly AgentImage[]
}

export type SendOutcome = 'sent' | 'notFound' | 'waiting' | WorkspaceStartCode

function sessionKey(name: string, cwd: string): string {
  return `${name}|${cwd}`
}

function withoutSessionIds(
  sessionIds: Readonly<Record<string, string>>,
  names: readonly string[],
): Readonly<Record<string, string>> {
  return Object.fromEntries(
    Object.entries(sessionIds).filter(([key]) => !names.some((name) => key.startsWith(`${name}|`))),
  )
}

function withoutSessions<Value>(
  bySession: Readonly<Record<string, Value>>,
  sessions: readonly string[],
): Readonly<Record<string, Value>> {
  return Object.fromEntries(Object.entries(bySession).filter(([name]) => !sessions.includes(name)))
}

function recentWith(recent: readonly string[], folder: string | null): readonly string[] {
  if (folder === null) {
    return recent
  }
  const others = recent.filter((item) => item.toLowerCase() !== folder.toLowerCase())
  return [folder, ...others].slice(0, MAX_RECENT_FOLDERS)
}

export class WorkspaceService {
  private state: WorkspaceState
  private config: WorkspaceConfig
  private queue: Promise<unknown> = Promise.resolve()
  private readonly sessions = new Map<string, AgentSession>()
  private lastCatalog: AgentCatalog | null // models and commands of the last live session
  private readonly waits = new Map<string, string>() // last wait (and request) per session, for onWait
  private readonly lastActivity = new Map<string, number>() // session -> its last chat change, ms
  private readonly platform: 'win32' | 'other'
  private readonly environment: Readonly<Record<string, string | undefined>>
  private readonly logError: (message: string, error: unknown) => void
  private readonly launcher: TicketLauncher
  private readonly readTitle = createTitleReader()

  constructor(private readonly deps: WorkspaceServiceDeps) {
    this.launcher = new TicketLauncher({
      config: () => this.config,
      board: deps.board,
      timesheet: deps.timesheet,
      createWorktree: deps.createWorktree,
      pending: deps.pending,
      openTab: (key) => this.openTicketTab(key),
      changed: () => {
        deps.events.broadcast({ type: 'workspace.changed' })
      },
    })
    this.state = deps.initialState
    this.lastCatalog = deps.initialCatalog ?? null
    this.config = deps.config
    this.platform = deps.platform ?? (process.platform === 'win32' ? 'win32' : 'other')
    this.environment = deps.environment ?? process.env
    this.logError = deps.logError ?? console.error
  }

  view(): WorkspaceView {
    const devRepo = this.config.devRepoPath
    return {
      configured: devRepo !== null && isDirectory(devRepo),
      tabs: this.state.tabs,
      sessions: this.state.tabs.flatMap((tab) =>
        tab.sessions.map((name) => this.sessionView(name)),
      ),
      starting: this.launcher.startingKeys(),
      recentFolders: this.state.recentFolders,
    }
  }

  // Null for an unknown tab.
  async fileGroups(tabId: string): Promise<readonly FileGroup[] | null> {
    const tab = this.findTab(tabId)
    return tab === undefined ? null : buildFileGroups(tab, this.config)
  }

  // False (logged) when VS Code could not be started.
  openEditor(targets: readonly string[]): Promise<boolean> {
    return openInVsCode(targets, {
      isWindows: this.platform === 'win32',
      environment: this.environment,
      spawn: this.deps.spawnEditor ?? spawnEditor,
      logError: this.logError,
    })
  }

  // False (logged) when Explorer could not be started.
  async revealInExplorer(target: string, isFile: boolean): Promise<boolean> {
    try {
      await (this.deps.spawnEditor ?? spawnEditor)(
        explorerCommand(target, isFile, this.environment),
      )
      return true
    } catch (error: unknown) {
      this.logError('Opening Explorer failed', error)
      return false
    }
  }

  localOnlyPaths(): readonly string[] {
    return this.config.localOnlyPaths
  }

  // Tickets with a running session: a ticket tab's, or any session whose folder sits in that ticket's worktree.
  runningTicketKeys(): ReadonlySet<string> {
    const keys = new Set<string>()
    for (const [name, session] of this.sessions) {
      if (!session.state.running) {
        continue
      }
      const tab = this.tabOf(name)
      const key = tab?.kind === 'ticket' ? tab.id : worktreeKeyOf(session.state.cwd ?? '')
      if (key !== null) {
        keys.add(key)
      }
    }
    return keys
  }

  // Running sessions keep their folder; the next start uses the new dev repo.
  configure(config: WorkspaceConfig): void {
    this.config = config
  }

  // Opens a folder tab; the name stays from the terminal days because the client calls it.
  // A chat closed earlier in the same folder becomes the new tab's, so its history shows and resumes.
  addTerminal(folder: string | null): Promise<void> {
    return this.enqueue(() => {
      const { tabs } = addTerminal(this.state, folder)
      const recentFolders = recentWith(this.state.recentFolders, folder)
      const name = tabs.at(-1)?.id ?? ''
      const cwd = folder ?? this.config.devRepoPath
      const closed = cwd === null ? undefined : this.closedFolderKey(cwd)
      if (cwd === null || closed === undefined) {
        return this.commit({ ...this.state, tabs, recentFolders }, true)
      }
      const { [closed]: sessionId = '', ...closedFolderSessions } = this.state.closedFolderSessions
      const sessionIds = { ...this.state.sessionIds, [sessionKey(name, cwd)]: sessionId }
      return this.commit(
        { ...this.state, tabs, recentFolders, sessionIds, closedFolderSessions },
        true,
      )
    })
  }

  // Puts a folder back at the given place (the undo of a forget); one already listed stays where it is.
  rememberRecentFolder(folder: string, index: number): Promise<void> {
    return this.enqueue(() => {
      const recent = this.state.recentFolders
      if (recent.some((item) => item.toLowerCase() === folder.toLowerCase())) {
        return Promise.resolve()
      }
      const at = Math.min(index, recent.length)
      const recentFolders = [...recent.slice(0, at), folder, ...recent.slice(at)].slice(
        0,
        MAX_RECENT_FOLDERS,
      )
      return this.commit({ ...this.state, recentFolders }, true)
    })
  }

  // Drops a folder from the add-tab menu; an open tab in it stays open.
  forgetRecentFolder(folder: string): Promise<void> {
    return this.enqueue(() => {
      const recentFolders = this.state.recentFolders.filter(
        (item) => item.toLowerCase() !== folder.toLowerCase(),
      )
      return recentFolders.length === this.state.recentFolders.length
        ? Promise.resolve()
        : this.commit({ ...this.state, recentFolders }, true)
    })
  }

  // For the ticket Start / Open flow: a no-op when the tab is already open.
  async openTicketTab(key: string): Promise<void> {
    await this.enqueue(() => this.commit({ ...this.state, ...openTicket(this.state, key) }, true))
    this.sendStartPrompt(key)
  }

  start(key: string): Promise<StartOutcome> {
    return this.launcher.start(key)
  }

  // After a restart: the Starts it cut off go on. One whose ticket left New and In progress since is dropped.
  async resumeStarts(isCurrent: (key: string) => boolean): Promise<void> {
    for (const key of this.deps.pending.starts) {
      if (!isCurrent(key)) {
        this.launcher.shipDone(key)
        continue
      }
      const outcome = await this.start(key)
      if (!outcome.ok) {
        this.logError(`Going on with the start of ${key} failed: ${outcome.error.code}`, null)
      }
    }
  }

  open(key: string, recreate: boolean): Promise<OpenOutcome> {
    return this.launcher.open(key, recreate)
  }

  addSession(tabId: string): Promise<WorkspaceOutcome> {
    return this.enqueue(async () => {
      if (this.findTab(tabId) === undefined) {
        return 'notFound'
      }
      await this.commit({ ...this.state, ...addSession(this.state, tabId) }, true)
      return 'ok'
    })
  }

  closeSession(name: string): Promise<WorkspaceOutcome> {
    return this.enqueue(async () => {
      const tab = this.tabOf(name)
      if (tab === undefined) {
        return 'notFound'
      }
      if (tab.sessions[0] === name) {
        return 'mainSession'
      }
      const { tabs } = closeSession(this.state, tab.id, name)
      const sessionIds = withoutSessionIds(this.state.sessionIds, [name])
      const efforts = withoutSessions(this.state.efforts, [name])
      const names = withoutSessions(this.state.names, [name])
      await this.commit({ ...this.state, tabs, sessionIds, efforts, names }, true)
      this.disposeSessions([name])
      return 'ok'
    })
  }

  closeTab(id: string): Promise<WorkspaceOutcome> {
    return this.enqueue(async () => {
      const tab = this.findTab(id)
      if (tab === undefined) {
        return 'notFound'
      }
      const { tabs } = closeTab(this.state, id)
      const sessionIds = withoutSessionIds(this.state.sessionIds, tab.sessions)
      const closedFolderSessions =
        tab.kind === 'terminal'
          ? { ...this.state.closedFolderSessions, ...this.folderSessionsOf(tab.id) }
          : this.state.closedFolderSessions
      const efforts = withoutSessions(this.state.efforts, tab.sessions)
      const names = withoutSessions(this.state.names, tab.sessions)
      await this.commit(
        { ...this.state, tabs, sessionIds, closedFolderSessions, efforts, names },
        true,
      )
      this.disposeSessions(tab.sessions)
      return 'ok'
    })
  }

  // 'ok' also when the tab is already there.
  moveTab(id: string, index: number): Promise<WorkspaceOutcome> {
    return this.enqueue(async () => {
      if (this.findTab(id) === undefined) {
        return 'notFound'
      }
      await this.commit({ ...this.state, ...moveTab(this.state, id, index) }, true)
      return 'ok'
    })
  }

  seen(name: string): void {
    this.sessions.get(name)?.seen()
    this.deps.onSeen?.(name)
  }

  hasSession(name: string): boolean {
    return this.tabOf(name) !== undefined
  }

  shutdown(): void {
    this.disposeSessions([...this.sessions.keys()])
  }

  // An image pasted into a prompt, found by its chat id (line offset * 100 + block); null when there is none.
  async chatImage(name: string, id: number): Promise<TranscriptImage | null> {
    if (this.tabOf(name) === undefined) {
      return null
    }
    const cwd = this.sessions.get(name)?.state.cwd ?? this.idleDirectory(name)
    const path = this.transcriptPath(name, cwd)
    if (path === null) {
      return null
    }
    try {
      const line = await readTranscriptLineAt(path, Math.floor(id / 100))
      return line === null ? null : transcriptImage(line, id % 100)
    } catch {
      return null // no transcript file yet
    }
  }

  // Null for an unknown session; messages come from the session id (init or saved), else the latest transcript of a main ticket session.
  chat(name: string): ChatView | null {
    if (this.tabOf(name) === undefined) {
      return null
    }
    const session = this.sessions.get(name)
    const cwd = session?.state.cwd ?? this.idleDirectory(name)
    const view = readChat(
      this.transcriptPath(name, cwd),
      cwd,
      session?.state.working === true,
      session?.state.cutAt,
    )
    const effort = this.state.efforts[name] ?? null
    if (session === undefined) {
      return { ...view, effort, mode: START_MODE, catalog: this.lastCatalog }
    }
    const { requests, running, mode, model, usage, catalog, background, stopHooks, updatingTo } =
      session.state
    // A live session reports the model at init; before that the transcript's last reply names it.
    return {
      ...view,
      background,
      stopHooks,
      updatingTo,
      requests,
      running,
      mode,
      effort,
      waiting: session.state.waiting,
      model: model ?? view.model,
      usage,
      catalog: catalog ?? this.lastCatalog,
    }
  }

  // The history before one of its messages; null for an unknown session or one with no transcript.
  async earlierChat(name: string, before: number): Promise<ChatPage | null> {
    if (this.tabOf(name) === undefined) {
      return null
    }
    const cwd = this.sessions.get(name)?.state.cwd ?? this.idleDirectory(name)
    const path = this.transcriptPath(name, cwd)
    try {
      return path === null ? null : await readEarlierChat(path, cwd, before)
    } catch (error: unknown) {
      this.deps.logError?.('Could not read the earlier chat', error)
      return null
    }
  }

  // What Claude answered in a session, oldest first; empty for an unknown session or one with no transcript.
  assistantTexts(name: string): readonly string[] {
    return (this.chat(name)?.messages ?? []).flatMap((message) =>
      message.role === 'assistant' && message.text !== null ? [message.text] : [],
    )
  }

  // True while a prompted turn runs or waits in the queue; false once it ended, also on an API error.
  isWorking(name: string): boolean {
    return this.sessions.get(name)?.state.working ?? false
  }

  // The folder a session works in, for the git facts under the composer; null for an unknown session.
  sessionDirectory(name: string): string | null {
    if (this.tabOf(name) === undefined) {
      return null
    }
    return this.sessions.get(name)?.state.cwd ?? this.idleDirectory(name)
  }

  // An open request blocks a new prompt: the user answers it first.
  // later: for the end of the running turn, not its next step.
  send(
    name: string,
    text: string,
    images: readonly AgentImage[] = [],
    quiet = false,
    later = false,
  ): SendOutcome {
    const session = this.session(name)
    if (session === null) {
      return 'notFound'
    }
    if (session.state.requests.length !== 0) {
      return 'waiting'
    }
    try {
      if (later) {
        session.sendLater(text, images)
      } else {
        session.send(text, images, quiet)
      }
      return 'sent'
    } catch (error: unknown) {
      if (error instanceof WorkspaceStartError) {
        return error.code
      }
      throw error
    }
  }

  // A question beside the chat, answered from what the chat holds; the chat itself does not change.
  async askAside(
    name: string,
    question: string,
    history: readonly AsideTurn[],
  ): Promise<AsideOutcome> {
    const session = this.session(name)
    if (session === null) {
      return { ok: false, code: 'sessionNotFound' }
    }
    try {
      const answer = await session.askAside(question, history)
      return answer === null ? { ok: false, code: 'asideFailed' } : { ok: true, answer }
    } catch (error: unknown) {
      if (error instanceof WorkspaceStartError) {
        return { ok: false, code: error.code }
      }
      this.logError(`A question beside the chat of ${name} failed`, error)
      return { ok: false, code: 'asideFailed' }
    }
  }

  // For work the app sends by itself: a running Claude between turns, asking nothing, with its cache still warm.
  isIdleAndWarm(name: string): boolean {
    const session = this.sessions.get(name)
    const last = this.lastActivity.get(name)
    if (session === undefined || last === undefined) {
      return false
    }
    const { running, working, requests } = session.state
    return running && !working && requests.length === 0 && this.now() - last < WARM_CACHE_MS
  }

  private now(): number {
    return (this.deps.now?.() ?? new Date()).getTime()
  }

  // 'sent' when a prompt may be sent now; a stopped session starts with it.
  promptState(name: string): PromptOutcome {
    if (this.tabOf(name) === undefined) {
      return 'notFound'
    }
    const requests = this.sessions.get(name)?.state.requests ?? []
    return requests.length === 0 ? 'sent' : 'waiting'
  }

  // For the Teams hand-off: a session that cannot start is notRunning. quiet: see AgentSession.send.
  prompt(name: string, text: string, quiet = false): PromptOutcome {
    const outcome = this.send(name, text, [], quiet)
    if (outcome === 'sent' || outcome === 'notFound' || outcome === 'waiting') {
      return outcome
    }
    this.logError(`Starting session ${name} failed: ${outcome}`, null)
    return 'notRunning'
  }

  answer(name: string, requestId: string, answer: ChatAnswer): 'ok' | 'notFound' | 'invalid' {
    if (this.tabOf(name) === undefined) {
      return 'notFound'
    }
    return this.sessions.get(name)?.answer(requestId, answer) ?? 'notFound'
  }

  // False for an unknown session; a stopped one has nothing to interrupt.
  // Null when the session is unknown or Claude has read the prompt already.
  async takeBackPrompt(name: string, id: string): Promise<TakenPrompt | null> {
    const prompt = await this.sessions.get(name)?.takeBack(id)
    return prompt == null ? null : { text: prompt.text, images: prompt.images }
  }

  async holdPrompt(name: string, id: string): Promise<boolean> {
    return (await this.sessions.get(name)?.hold(id)) ?? false
  }

  async sendPromptNow(name: string, id: string): Promise<boolean> {
    return (await this.sessions.get(name)?.sendNow(id)) ?? false
  }

  async interrupt(name: string): Promise<boolean> {
    if (this.tabOf(name) === undefined) {
      return false
    }
    await this.sessions.get(name)?.interrupt()
    return true
  }

  // False for an unknown session.
  async stopBackground(name: string): Promise<boolean> {
    if (this.tabOf(name) === undefined) {
      return false
    }
    await this.sessions.get(name)?.stopBackground()
    return true
  }

  // Null for a name that is no session of an open tab.
  pastChats(name: string): readonly PastChat[] | null {
    if (this.tabOf(name) === undefined) {
      return null
    }
    const cwd = this.sessions.get(name)?.state.cwd ?? this.idleDirectory(name)
    return cwd === null ? [] : listPastChats(this.projectsRoot(), cwd, this.shownChatId(name, cwd))
  }

  // The next prompt resumes the picked chat; an idle session stops so it can, a working one is left alone.
  resumeChat(name: string, sessionId: string): Promise<ResumeOutcome> {
    return this.enqueue(async (): Promise<ResumeOutcome> => {
      if (this.tabOf(name) === undefined) {
        return 'notFound'
      }
      const session = this.sessions.get(name)
      if (session?.state.working === true) {
        return 'claudeWorking'
      }
      const cwd = session?.state.cwd ?? this.idleDirectory(name)
      const id = sessionId.toLowerCase()
      if (cwd === null || !isGuid(id) || !transcriptExists(this.projectsRoot(), cwd, id)) {
        return 'chatNotFound'
      }
      this.disposeSessions([name])
      const sessionIds = { ...this.state.sessionIds, [sessionKey(name, cwd)]: id }
      // The name was given to the chat that was here.
      const names = withoutSessions(this.state.names, [name])
      await this.commit({ ...this.state, sessionIds, names }, true)
      this.deps.events.broadcast({ type: 'chat.changed' })
      return 'ok'
    })
  }

  // Takes a prompt back out of the chat, so the next one is asked in its place.
  askAgain(name: string, promptId: string): Promise<AskAgainOutcome> {
    return this.enqueue(async (): Promise<AskAgainOutcome> => {
      const session = this.session(name)
      if (session === null) {
        return 'notFound'
      }
      const cwd = session.state.cwd ?? this.idleDirectory(name)
      const path = this.transcriptPath(name, cwd)
      const sessionId = cwd === null ? null : this.shownChatId(name, cwd)
      if (path === null || sessionId === null) {
        return 'cannotAskAgain'
      }
      let point: ChatCut | null
      try {
        point = chatCutPoint((await readTranscriptLinesAsync(path)).lines, promptId)
      } catch {
        return 'cannotAskAgain' // the transcript is gone
      }
      if (point === null) {
        return 'cannotAskAgain'
      }
      return session.cutChat({ promptId, sessionId, keepTo: point.keepTo }) ? 'ok' : 'claudeWorking'
    })
  }

  // False for an unknown session; a stopped one keeps the mode for its next start.
  async rewind(name: string, messageId: string, dryRun: boolean): Promise<AgentRewind | null> {
    const session = this.session(name)
    return session === null ? null : session.rewind(messageId, dryRun)
  }

  async setModel(name: string, model: string): Promise<boolean> {
    const session = this.session(name)
    if (session === null) {
      return false
    }
    await session.setModel(model)
    return true
  }

  // Kept with the session, so a restart starts Claude on it again.
  setEffort(name: string, effort: AgentEffort): Promise<boolean> {
    return this.enqueue(async () => {
      const session = this.session(name)
      if (session === null) {
        return false
      }
      await session.setEffort(effort)
      await this.commit(
        { ...this.state, efforts: { ...this.state.efforts, [name]: effort } },
        false,
      )
      this.deps.events.broadcast({ type: 'chat.changed' })
      return true
    })
  }

  // An empty name goes back to what the chat is about. False for an unknown session.
  setName(name: string, given: string): Promise<boolean> {
    return this.enqueue(async () => {
      if (this.tabOf(name) === undefined) {
        return false
      }
      const others = withoutSessions(this.state.names, [name])
      const names = given === '' ? others : { ...others, [name]: given }
      await this.commit({ ...this.state, names }, true)
      return true
    })
  }

  // What a session is called: the user's name for it, else its chat's title.
  titleOf(name: string): string | null {
    const given = this.state.names[name]
    if (given !== undefined) {
      return given
    }
    const cwd = this.sessions.get(name)?.state.cwd ?? this.idleDirectory(name)
    const path = this.transcriptPath(name, cwd)
    return path === null ? null : this.readTitle(path)
  }

  async setMode(name: string, mode: AgentMode): Promise<boolean> {
    const session = this.session(name)
    if (session === null) {
      return false
    }
    await session.setMode(mode)
    return true
  }

  // Null for a name that is no session of an open tab.
  private session(name: string): AgentSession | null {
    if (this.tabOf(name) === undefined) {
      return null
    }
    const existing = this.sessions.get(name)
    if (existing !== undefined) {
      return existing
    }
    const session = new AgentSession({
      name,
      agent: this.deps.agent,
      updateClaude: this.deps.updateClaude,
      directory: () => this.directoryOf(name),
      resumeId: (cwd) => this.resumeId(name, cwd),
      continueLatest: (cwd) => this.continueLatest(name, cwd),
      savedModel: (cwd) => readChat(this.transcriptPath(name, cwd), cwd, false).model,
      mode: () => START_MODE,
      effort: () => this.state.efforts[name] ?? null,
      onCatalog: (catalog) => {
        // Reported at every turn, nearly always the same.
        if (JSON.stringify(catalog) !== JSON.stringify(this.lastCatalog)) {
          this.lastCatalog = catalog
          this.deps.saveCatalog?.(catalog)
        }
      },
      onChange: () => {
        this.lastActivity.set(name, this.now())
        this.deps.events.broadcast({ type: 'chat.changed' })
      },
      onAttention: () => {
        this.onAttention(name)
      },
      onSessionId: (cwd, sessionId) => {
        this.onSessionId(name, cwd, sessionId)
      },
    })
    this.sessions.set(name, session)
    return session
  }

  // Runs once, right after Start opened the tab of a worktree it created.
  private sendStartPrompt(key: string): void {
    const prompt = this.launcher.pendingPrompt(key)
    if (prompt === null) {
      return
    }
    const outcome = this.send(key, prompt)
    if (outcome === 'sent') {
      this.launcher.shipDone(key)
    } else {
      // Still pending: the next Start or open of the ticket sends it.
      this.logError(`The start prompt of ${key} was not sent: ${outcome}`, null)
    }
  }

  private onAttention(name: string): void {
    const session = this.sessions.get(name)
    const tab = this.tabOf(name)
    if (session !== undefined && tab !== undefined) {
      const wait = this.waitOf(session)
      const request = firstPermission(session.state.requests)
      const key = wait === 'permission' ? `${wait} ${request?.id ?? ''}` : wait
      const previous = this.waits.get(name) ?? null
      if (key === null) {
        this.waits.delete(name)
      } else {
        this.waits.set(name, key)
      }
      if (wait !== null && key !== previous) {
        this.deps.onWait?.(name, tab, wait, wait === 'finished' && session.state.quiet, request)
      }
    }
    this.deps.events.broadcast({ type: 'workspace.changed' })
  }

  private onSessionId(name: string, cwd: string, sessionId: string): void {
    if (!isGuid(sessionId)) {
      return
    }
    this.rememberSessionId(name, cwd, sessionId.toLowerCase()).catch((error: unknown) => {
      this.logError(`Saving the session id of ${name} failed`, error)
    })
  }

  private waitOf(session: AgentSession): WaitReason | null {
    const { requests, finished } = session.state
    return waitOfRequests(requests) ?? (finished ? 'finished' : null)
  }

  private sessionView(name: string): SessionView {
    const session = this.sessions.get(name)
    const title = this.titleOf(name)
    const named = this.state.names[name] !== undefined
    if (session === undefined) {
      return { name, running: false, working: false, wait: null, title, named }
    }
    const { running, working } = session.state
    return { name, running, working, wait: this.waitOf(session), title, named }
  }

  private projectsRoot(): string {
    return join(this.deps.homeDir, '.claude', 'projects')
  }

  // cwd -> chat id of a folder tab's main session, by every folder it ran in.
  private folderSessionsOf(name: string): Record<string, string> {
    const prefix = `${name}|`
    return Object.fromEntries(
      Object.entries(this.state.sessionIds)
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, sessionId]) => [key.slice(prefix.length), sessionId]),
    )
  }

  // Windows paths compare without case.
  private closedFolderKey(cwd: string): string | undefined {
    const wanted = this.platform === 'win32' ? cwd.toLowerCase() : cwd
    return Object.keys(this.state.closedFolderSessions).find(
      (key) => (this.platform === 'win32' ? key.toLowerCase() : key) === wanted,
    )
  }

  private savedSessionId(name: string, cwd: string): string | null {
    return this.state.sessionIds[sessionKey(name, cwd)] ?? null
  }

  private resumeId(name: string, cwd: string): string | null {
    const saved = this.savedSessionId(name, cwd)
    return saved !== null && transcriptExists(this.projectsRoot(), cwd, saved) ? saved : null
  }

  // Only the main session of a ticket picks up the latest transcript of its worktree.
  private continueLatest(name: string, cwd: string): boolean {
    return this.isMainTicketSession(name) && folderHasTranscripts(this.projectsRoot(), cwd)
  }

  private isMainTicketSession(name: string): boolean {
    const tab = this.tabOf(name)
    return tab?.kind === 'ticket' && tab.id === name
  }

  // The chat the session shows: its live id, the saved one, or (a main ticket session not started yet) the
  // transcript `continue` picks up on its first prompt.
  private shownChatId(name: string, cwd: string): string | null {
    return (
      this.sessions.get(name)?.state.sessionId ??
      this.savedSessionId(name, cwd) ??
      (this.isMainTicketSession(name) ? latestTranscriptId(this.projectsRoot(), cwd) : null)
    )
  }

  private transcriptPath(name: string, cwd: string | null): string | null {
    if (cwd === null) {
      return null
    }
    const id = this.shownChatId(name, cwd)
    if (id === null || !isGuid(id)) {
      return null
    }
    const path = join(projectFolder(this.projectsRoot(), cwd), `${id.toLowerCase()}.jsonl`)
    return isAcceptedPath(path, this.projectsRoot(), this.platform) ? path : null
  }

  // The folder a stopped session would start in; null when it cannot start.
  private idleDirectory(name: string): string | null {
    try {
      const { path, fallback } = this.directoryOf(name)
      return isDirectory(path) || fallback === null ? path : fallback
    } catch (error: unknown) {
      if (error instanceof WorkspaceStartError) {
        return null
      }
      throw error
    }
  }

  // /clear starts a new claude session id, which the next init brings in.
  private rememberSessionId(name: string, cwd: string, sessionId: string): Promise<void> {
    return this.enqueue(() => {
      const key = sessionKey(name, cwd)
      if (this.tabOf(name) === undefined || this.state.sessionIds[key] === sessionId) {
        return Promise.resolve()
      }
      const sessionIds = { ...this.state.sessionIds, [key]: sessionId }
      return this.commit({ ...this.state, sessionIds }, false)
    })
  }

  private directoryOf(name: string): SessionDirectory {
    const tab = this.tabOf(name)
    if (tab === undefined) {
      throw new WorkspaceStartError('sessionNotFound')
    }
    const devRepo = this.config.devRepoPath
    if (tab.kind === 'ticket') {
      if (devRepo === null) {
        throw new WorkspaceStartError('workspaceNotConfigured')
      }
      return { path: join(devRepo, '.claude', 'worktrees', tab.id), fallback: null }
    }
    const fallback = devRepo !== null && isDirectory(devRepo) ? devRepo : null
    const path = tab.folder ?? devRepo
    if (path === null || (!isDirectory(path) && fallback === null)) {
      throw new WorkspaceStartError('workspaceNotConfigured')
    }
    return { path, fallback }
  }

  private disposeSessions(names: readonly string[]): void {
    for (const name of names) {
      const session = this.sessions.get(name)
      this.sessions.delete(name)
      this.waits.delete(name)
      session?.dispose()
    }
  }

  private findTab(id: string): WorkspaceTab | undefined {
    return this.state.tabs.find((tab) => tab.id === id)
  }

  private tabOf(name: string): WorkspaceTab | undefined {
    return this.state.tabs.find((tab) => tab.sessions.includes(name))
  }

  private enqueue<Result>(work: () => Promise<Result>): Promise<Result> {
    const run = this.queue.then(work)
    this.queue = run.catch(() => undefined)
    return run
  }

  // Saved to disk first, so a failed write leaves memory as it was.
  private async commit(next: WorkspaceState, broadcast: boolean): Promise<void> {
    if (JSON.stringify(next) === JSON.stringify(this.state)) {
      return
    }
    await this.deps.save(next)
    this.state = next
    if (broadcast) {
      this.deps.events.broadcast({ type: 'workspace.changed' })
    }
  }
}

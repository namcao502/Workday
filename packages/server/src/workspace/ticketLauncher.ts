import {
  isTicketKey,
  type AppError,
  type OpenOutcome,
  type StartOutcome,
  type WorkspaceConfig,
} from '@workmate/core'
import { isDirectory } from './agentSession.js'
import { worktreePathOf } from './ticketWorktrees.js'
import type { WorktreeOptions, WorktreeResult } from './worktreeService.js'

export interface TicketLauncherDeps {
  readonly config: () => WorkspaceConfig
  readonly board: {
    readonly parentKeyOf: (key: string) => string | null
    readonly start: (key: string) => Promise<void>
  }
  readonly timesheet: { readonly queueToday: (keys: readonly string[]) => Promise<unknown> }
  readonly createWorktree: (options: WorktreeOptions) => Promise<WorktreeResult>
  readonly openTab: (key: string) => Promise<void>
  readonly changed: () => void
  // The keys whose start prompt still has to go out, kept across a restart.
  readonly pending: { readonly starts: readonly string[]; setStarts(keys: readonly string[]): void }
}

const OK: StartOutcome = { ok: true, warning: null }

function refusal(code: 'invalidKey' | 'workspaceNotConfigured'): StartOutcome {
  return { ok: false, error: { code } }
}

function outcomeOf(result: WorktreeResult): StartOutcome {
  if (result === 'created') {
    return OK
  }
  const code = result === 'failed' ? 'worktreeFailed' : result
  const error: AppError = { code }
  return result === 'mainNotMerged' ? { ok: true, warning: error } : { ok: false, error }
}

// Start / Open of a ticket tab. Git runs outside the workspace's serial chain, so a slow fetch blocks nothing else.
export class TicketLauncher {
  private readonly starting = new Set<string>()

  constructor(private readonly deps: TicketLauncherDeps) {}

  startingKeys(): readonly string[] {
    return [...this.starting]
  }

  // Null once the start prompt was sent, or when the worktree was not created by Start.
  pendingPrompt(key: string): string | null {
    const prompt = this.deps.config().startPrompt
    return this.deps.pending.starts.includes(key) && prompt !== null
      ? prompt.replaceAll('{key}', key)
      : null
  }

  shipDone(key: string): void {
    const { starts } = this.deps.pending
    if (starts.includes(key)) {
      this.deps.pending.setStarts(starts.filter((other) => other !== key))
    }
  }

  async start(key: string): Promise<StartOutcome> {
    const devRepo = this.devRepo(key)
    if (typeof devRepo !== 'string') {
      return devRepo
    }
    if (this.starting.has(key)) {
      return OK
    }
    // Marked before any await: a second Start for the key must see it.
    this.begin(key)
    let outcome: StartOutcome
    try {
      const path = worktreePathOf(devRepo, key)
      if (isDirectory(path)) {
        outcome = OK
      } else {
        // Marked first: a restart while git works must still know this ticket was being started.
        this.deps.pending.setStarts([...new Set([...this.deps.pending.starts, key])])
        const result = await this.create(devRepo, key)
        if (result !== 'created') {
          this.shipDone(key)
        }
        outcome = outcomeOf(result)
      }
      // A failed one stays in Available, where Start tries again.
      if (outcome.ok) {
        await this.deps.board.start(key)
        await this.deps.timesheet.queueToday([key])
        await this.deps.openTab(key)
      }
    } finally {
      this.end(key)
    }
    return outcome
  }

  async open(key: string, recreate: boolean): Promise<OpenOutcome> {
    const devRepo = this.devRepo(key)
    if (typeof devRepo !== 'string') {
      return devRepo
    }
    if (this.starting.has(key)) {
      return OK
    }
    if (isDirectory(worktreePathOf(devRepo, key))) {
      await this.openStarted(key)
      return OK
    }
    if (!recreate) {
      return { ok: false, confirmRecreate: true }
    }
    this.begin(key)
    try {
      const outcome = outcomeOf(await this.create(devRepo, key))
      if (outcome.ok) {
        await this.openStarted(key)
      }
      return outcome
    } finally {
      this.end(key)
    }
  }

  // An opened ticket is being worked on: one still in Available moves to In Progress, so its PRs get tracked.
  private async openStarted(key: string): Promise<void> {
    await this.deps.board.start(key)
    await this.deps.openTab(key)
  }

  // The dev repo, or the refusal to return.
  private devRepo(key: string): string | StartOutcome {
    if (!isTicketKey(key)) {
      return refusal('invalidKey')
    }
    const { devRepoPath } = this.deps.config()
    return devRepoPath === null || !isDirectory(devRepoPath)
      ? refusal('workspaceNotConfigured')
      : devRepoPath
  }

  private create(devRepo: string, key: string): Promise<WorktreeResult> {
    return this.deps.createWorktree({
      ticketKey: key,
      repoPath: devRepo,
      worktreePath: worktreePathOf(devRepo, key),
      parentKey: this.deps.board.parentKeyOf(key),
    })
  }

  private begin(key: string): void {
    this.starting.add(key)
    this.deps.changed()
  }

  private end(key: string): void {
    this.starting.delete(key)
    this.deps.changed()
  }
}

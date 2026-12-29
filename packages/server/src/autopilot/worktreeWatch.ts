// Looks at the worktrees of the tickets being worked: a branch the remote moved on (and this one did not) can be
// pulled; commits left unpushed for a while can be pushed. Proposed to the autopilot, once per state of the branch.
import type { AutopilotAction, AutopilotProposal } from '@workmate/core'

export interface WorktreeState {
  readonly head: string | null
  readonly ahead: number | null // null: the branch is not on the remote
  readonly behind: number | null
  readonly lastCommitAt: number | null // epoch ms of HEAD's commit
}

export interface WorktreeWatchDeps {
  readonly workingKeys: () => readonly string[]
  readonly worktreesOf: (ticketKey: string) => Promise<readonly string[]>
  readonly fetch: (cwd: string) => Promise<boolean>
  readonly read: (cwd: string) => Promise<WorktreeState>
  // Nothing uncommitted and the ticket's Claude is not in a turn.
  readonly canTouch: (cwd: string, ticketKey: string) => Promise<boolean>
  readonly handles: (action: AutopilotAction) => boolean
  readonly propose: (proposals: readonly AutopilotProposal[]) => Promise<void>
  readonly now: () => number
  readonly logError: (message: string, error: unknown) => void
}

// Commits this old with nothing after them are done, not a commit in the middle of a change.
export const PUSH_AFTER_MS = 30 * 60_000
// A scan fetches every worktree: run with the PR check, but at most this often.
export const SCAN_EVERY_MS = 15 * 60_000

// What the worktree's branch calls for: pull when only the remote moved, push when only this side did (a while ago).
export function worktreeAction(state: WorktreeState, now: number): AutopilotAction | null {
  const { ahead, behind } = state
  if (ahead === null || behind === null) {
    return null
  }
  if (behind > 0 && ahead === 0) {
    return 'pullBranch'
  }
  const old = state.lastCommitAt !== null && now - state.lastCommitAt >= PUSH_AFTER_MS
  return ahead > 0 && behind === 0 && old ? 'pushBranch' : null
}

export class WorktreeWatch {
  // Per worktree, the branch state last proposed: a skipped proposal is not asked again until the branch moves.
  private readonly told = new Map<string, string>()
  private running = false
  private lastScan: number | null = null

  constructor(private readonly deps: WorktreeWatchDeps) {}

  async scan(): Promise<void> {
    const now = this.deps.now()
    const recent = this.lastScan !== null && now - this.lastScan < SCAN_EVERY_MS
    const wanted = this.deps.handles('pullBranch') || this.deps.handles('pushBranch')
    if (this.running || recent || !wanted) {
      return
    }
    this.running = true
    this.lastScan = now
    try {
      const proposals: AutopilotProposal[] = []
      for (const ticketKey of this.deps.workingKeys()) {
        for (const cwd of await this.deps.worktreesOf(ticketKey)) {
          const proposal = await this.check(ticketKey, cwd)
          proposals.push(...(proposal === null ? [] : [proposal]))
        }
      }
      if (proposals.length !== 0) {
        await this.deps.propose(proposals)
      }
    } catch (error: unknown) {
      this.deps.logError('Checking the ticket worktrees failed', error)
    } finally {
      this.running = false
    }
  }

  private async check(ticketKey: string, cwd: string): Promise<AutopilotProposal | null> {
    await this.deps.fetch(cwd)
    const state = await this.deps.read(cwd)
    const action = worktreeAction(state, this.deps.now())
    const mark = `${String(state.head)}:${String(state.ahead)}:${String(state.behind)}`
    if (action === null || !this.deps.handles(action) || this.told.get(cwd) === mark) {
      return null
    }
    if (!(await this.deps.canTouch(cwd, ticketKey))) {
      return null
    }
    this.told.set(cwd, mark)
    return { ticketKey, action, detail: cwd }
  }
}

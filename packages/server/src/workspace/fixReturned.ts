// A ticket QC sent back (Jira status QA Failed, Reopened): its own Claude reads why and fixes it in the same worktree.
import {
  isReturned,
  type AppError,
  type BoardState,
  type OpenOutcome,
  type StatusFlow,
} from '@workmate/core'
import type { PromptOutcome } from '../teams/teamsHandOff.js'
import { PROMPT_ERRORS, type FixBugOutcome } from './fixBug.js'

export interface ReturnedFixerDeps {
  readonly board: { snapshot(): BoardState }
  readonly workspace: {
    open(key: string, recreate: boolean): Promise<OpenOutcome>
    prompt(session: string, text: string): PromptOutcome
  }
  readonly timesheet: { queueToday(keys: readonly string[]): Promise<unknown> }
  readonly flow: () => StatusFlow | null
  readonly logError: (message: string, error: unknown) => void
}

export function returnedLine(key: string, status: string): string {
  return (
    `QC sent ${key} back (Jira status "${status}"). Read the newest comments and attachments of ${key} on Jira ` +
    'to see what failed, fix it in this worktree and test it, then git-push; if the PR of that branch is already ' +
    'merged, open a new one with pr-create. If the comments do not say what failed, ask me.'
  )
}

function refused(error: AppError): FixBugOutcome {
  return { ok: false, error }
}

export class ReturnedFixer {
  private readonly running = new Set<string>()

  constructor(private readonly deps: ReturnedFixerDeps) {}

  // A worktree cleaned up since is made again from the ticket's branch.
  async fix(key: string): Promise<FixBugOutcome> {
    const status = this.deps.board.snapshot().inProgress[key]?.status ?? null
    const flow = this.deps.flow()
    if (status === null || flow === null || !isReturned(status, flow)) {
      return refused({ code: 'notReturned' })
    }
    if (this.running.has(key)) {
      return refused({ code: 'busy' })
    }
    this.running.add(key)
    try {
      const opened = await this.deps.workspace.open(key, true)
      if (!opened.ok) {
        return refused('error' in opened ? opened.error : { code: 'worktreeMissing' })
      }
      const sent = this.send(key, returnedLine(key, status))
      if (sent !== null) {
        return refused(sent)
      }
      await this.deps.timesheet.queueToday([key])
      return { ok: true }
    } finally {
      this.running.delete(key)
    }
  }

  // Null when the line went out.
  private send(key: string, line: string): AppError | null {
    try {
      const outcome = this.deps.workspace.prompt(key, line)
      return outcome === 'sent' ? null : { code: PROMPT_ERRORS[outcome] }
    } catch (error: unknown) {
      this.deps.logError(`Handing ${key} back to its Claude failed`, error)
      return { code: 'claudeNotRunning' }
    }
  }
}

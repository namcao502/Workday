// Carries out what the autopilot decided. Git and Start run here and end at once; pr-refresh and a build fix go to
// the ticket's Claude, and how they ended is read from the worktree once the turn that got the line is over.
import type { AutopilotProposal } from '@workmate/core'
import type { GitResult } from '../workspace/git.js'
import type { AutopilotRunResult } from './autopilotService.js'

const GIT_TIMEOUT_MS = 120_000

export interface AutopilotRunnerDeps {
  readonly queueLine: (ticketKey: string, line: string) => Promise<void>
  readonly start: (key: string) => Promise<{ readonly ok: boolean }>
  readonly fixBug: (key: string) => Promise<{ readonly ok: boolean }>
  readonly isQcBug: (key: string) => boolean
  readonly queueDay: (date: string, keys: readonly string[]) => Promise<{ readonly ok: boolean }>
  readonly git: (cwd: string, args: readonly string[], timeoutMs: number) => Promise<GitResult>
  // Safe to touch: nothing uncommitted and the ticket's Claude is not in a turn.
  readonly canTouch: (cwd: string, ticketKey: string) => Promise<boolean>
  // After the ticket's Claude ended its turn: pushed and no merge left half done.
  readonly settled: (ticketKey: string) => Promise<boolean>
  readonly onOutcome: (proposal: AutopilotProposal, outcome: 'done' | 'failed') => void
}

// The prompt for a failed PR build; detail is the PR's link.
export function fixBuildLine(prUrl: string): string {
  return `The PR build failed (${prUrl}). Read the failed run's log in Azure DevOps, fix the cause, then commit and push.`
}

export function lineFor(proposal: AutopilotProposal): string | null {
  switch (proposal.action) {
    case 'refreshBehind':
    case 'refreshConflict':
      return `pr-refresh ${proposal.ticketKey}`
    case 'fixBuild':
      return proposal.detail === undefined ? null : fixBuildLine(proposal.detail)
    default:
      return null
  }
}

function outcomeOf(ok: boolean): AutopilotRunResult {
  return ok ? 'done' : 'failed'
}

export class AutopilotRunner {
  // Lines handed to a ticket's Claude: waiting to go out, then out and waiting for the turn to end.
  private readonly waiting = new Map<string, AutopilotProposal[]>() // line (it names the ticket or the PR)
  private readonly sent = new Map<string, AutopilotProposal[]>() // session

  constructor(private readonly deps: AutopilotRunnerDeps) {}

  async run(proposal: AutopilotProposal): Promise<AutopilotRunResult> {
    const { ticketKey, action, detail } = proposal
    const line = lineFor(proposal)
    if (line !== null) {
      this.waiting.set(line, [...(this.waiting.get(line) ?? []), proposal])
      await this.deps.queueLine(ticketKey, line)
      return 'handed'
    }
    switch (action) {
      case 'startTicket': {
        const outcome = await (this.deps.isQcBug(ticketKey)
          ? this.deps.fixBug(ticketKey)
          : this.deps.start(ticketKey))
        return outcomeOf(outcome.ok)
      }
      case 'logDay': {
        const keys = (detail ?? '').split(',').filter((key) => key !== '')
        return keys.length === 0
          ? 'failed'
          : outcomeOf((await this.deps.queueDay(ticketKey, keys)).ok)
      }
      case 'pullBranch':
      case 'pushBranch':
        return this.runGit(proposal)
      default:
        return 'failed'
    }
  }

  // AutoLineRunner sent a line to a session (a QC bug's line goes to its parent's session).
  lineSent(session: string, line: string): void {
    const proposals = this.waiting.get(line)
    if (proposals === undefined) {
      return
    }
    this.waiting.delete(line)
    this.sent.set(session, [...(this.sent.get(session) ?? []), ...proposals])
  }

  // A session's turn ended: what it was handed is judged by its worktree.
  async turnEnded(session: string): Promise<void> {
    const proposals = this.sent.get(session)
    if (proposals === undefined) {
      return
    }
    this.sent.delete(session)
    const ok = await this.deps.settled(session)
    for (const proposal of proposals) {
      this.deps.onOutcome(proposal, ok ? 'done' : 'failed')
    }
  }

  // Checked again now: the worktree may have changed since the proposal.
  private async runGit(proposal: AutopilotProposal): Promise<AutopilotRunResult> {
    const cwd = proposal.detail
    if (cwd === undefined || !(await this.deps.canTouch(cwd, proposal.ticketKey))) {
      return 'failed'
    }
    const current = await this.deps.git(cwd, ['branch', '--show-current'], GIT_TIMEOUT_MS)
    const branch = current.stdout.trim()
    if (!current.ok || branch === '') {
      return 'failed'
    }
    // Named, since the branch may still follow origin/main.
    const args =
      proposal.action === 'pullBranch'
        ? ['pull', '--ff-only', '--quiet', 'origin', branch]
        : ['push', '--quiet', 'origin', branch]
    return outcomeOf((await this.deps.git(cwd, args, GIT_TIMEOUT_MS)).ok)
  }
}

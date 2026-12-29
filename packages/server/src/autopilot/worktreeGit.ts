// The git reads the autopilot needs on a ticket worktree. Every read passes --no-optional-locks so it never
// holds the index while Claude works there.
import { runGit } from '../workspace/git.js'
import { parseAheadBehind, syncRange } from '../workspace/gitStatus.js'
import type { WorktreeState } from './worktreeWatch.js'

const READ_TIMEOUT_MS = 10_000
const MS_PER_SECOND = 1000

async function read(cwd: string, ...args: string[]): Promise<string | null> {
  const result = await runGit(cwd, ['--no-optional-locks', ...args], READ_TIMEOUT_MS)
  return result.ok ? result.stdout.trim() : null
}

export async function readWorktree(cwd: string): Promise<WorktreeState> {
  const head = await read(cwd, 'rev-parse', 'HEAD')
  const branch = (await read(cwd, 'branch', '--show-current')) ?? ''
  const sync = await read(cwd, 'rev-list', '--left-right', '--count', syncRange(branch))
  const committed = await read(cwd, 'log', '-1', '--format=%ct')
  const seconds = committed === null ? Number.NaN : Number(committed)
  return {
    head,
    ...parseAheadBehind(sync ?? ''),
    lastCommitAt: Number.isFinite(seconds) ? seconds * MS_PER_SECOND : null,
  }
}

// No change to a tracked file: a pull or push then cannot mix with work in progress. Untracked files do not count.
export async function isClean(cwd: string): Promise<boolean> {
  return (await read(cwd, 'status', '--porcelain', '--untracked-files=no')) === ''
}

// After the ticket's Claude ran pr-refresh or a build fix: no merge left half done and nothing left to push.
export async function isSettled(cwd: string): Promise<boolean> {
  const unmerged = await read(cwd, 'ls-files', '--unmerged')
  const state = await readWorktree(cwd)
  return unmerged === '' && state.ahead === 0
}

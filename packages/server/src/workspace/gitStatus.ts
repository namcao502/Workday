import { runGit } from './git.js'
import { parentMergeBase, subTaskParentOf } from './gitChanges.js'

const GIT_TIMEOUT_MS = 5_000
const FETCH_TIMEOUT_MS = 60_000
const AHEAD_BEHIND = /^(\d+)\s+(\d+)/
const SHORTSTAT = /(\d+) insertions?\(\+\)|(\d+) deletions?\(-\)/g

export interface GitStatus {
  readonly branch: string | null
  readonly added: number
  readonly removed: number
  // Against the same branch on the remote as of the last fetch; null when it was never pushed.
  readonly ahead: number | null // commits to push
  readonly behind: number | null // commits to pull
}

// HEAD against the branch of the same name on the remote. Not @{upstream}: a ticket branch made from origin/main
// follows main until it is pushed, and main's commits are nothing to pull into it.
export function syncRange(branch: string): string {
  return `HEAD...refs/remotes/origin/${branch}`
}

const NO_UPSTREAM = { ahead: null, behind: null } as const

// "3 files changed, 10 insertions(+), 2 deletions(-)" -> added 10, removed 2.
export function parseShortstat(text: string): { added: number; removed: number } {
  let added = 0
  let removed = 0
  for (const match of text.matchAll(SHORTSTAT)) {
    added += Number(match[1] ?? 0)
    removed += Number(match[2] ?? 0)
  }
  return { added, removed }
}

// "2\t5" from rev-list --left-right --count of syncRange -> 2 to push, 5 to pull.
export function parseAheadBehind(text: string): Pick<GitStatus, 'ahead' | 'behind'> {
  const match = AHEAD_BEHIND.exec(text)
  return match === null ? NO_UPSTREAM : { ahead: Number(match[1]), behind: Number(match[2]) }
}

// The branch and the lines changed since it left origin/main, or a sub-task's parent (working tree included); empty outside a repo.
export async function readGitStatus(cwd: string): Promise<GitStatus> {
  const read = (...args: string[]): ReturnType<typeof runGit> =>
    runGit(cwd, ['--no-optional-locks', ...args], GIT_TIMEOUT_MS)
  const branch = await read('branch', '--show-current')
  if (!branch.ok) {
    return { branch: null, added: 0, removed: 0, ...NO_UPSTREAM }
  }
  const name = branch.stdout.trim()
  const parentKey = name === '' ? null : await subTaskParentOf(cwd, name)
  const mergeBase =
    parentKey === null
      ? await read('merge-base', 'HEAD', 'origin/main')
      : await parentMergeBase(cwd, 'HEAD', parentKey)
  const base = mergeBase.ok ? mergeBase.stdout.trim() : 'HEAD'
  const stat = await read('diff', '--shortstat', base)
  const sync = await read('rev-list', '--left-right', '--count', syncRange(name))
  return {
    branch: name === '' ? null : name,
    ...(stat.ok ? parseShortstat(stat.stdout) : { added: 0, removed: 0 }),
    ...(sync.ok ? parseAheadBehind(sync.stdout) : NO_UPSTREAM),
  }
}

// Brings the remote's branches up to date so behind counts what is really there to pull; the next read is fresh.
export async function fetchUpstream(cwd: string): Promise<boolean> {
  const result = await runGit(cwd, ['fetch', '--quiet', '--no-tags', 'origin'], FETCH_TIMEOUT_MS)
  recentStatus.delete(cwd)
  return result.ok
}

// The chat refetches on every message, and `git diff --shortstat` over a big repo takes a few hundred ms:
// a result is reused for a few seconds, and callers that arrive meanwhile share the one running read.
const STATUS_TTL_MS = 5_000
const recentStatus = new Map<string, { readonly at: number; readonly status: Promise<GitStatus> }>()

export function readGitStatusCached(cwd: string, now: () => number = Date.now): Promise<GitStatus> {
  const recent = recentStatus.get(cwd)
  if (recent !== undefined && now() - recent.at < STATUS_TTL_MS) {
    return recent.status
  }
  const status = readGitStatus(cwd)
  recentStatus.set(cwd, { at: now(), status })
  return status
}

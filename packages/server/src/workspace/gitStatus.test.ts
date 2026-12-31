import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { runGit } from './git.js'
import {
  fetchUpstream,
  parseAheadBehind,
  parseShortstat,
  readGitStatus,
  readGitStatusCached,
} from './gitStatus.js'

it('sums insertions and deletions from a shortstat line', () => {
  expect(parseShortstat(' 3 files changed, 947 insertions(+), 117 deletions(-)\n')).toEqual({
    added: 947,
    removed: 117,
  })
  expect(parseShortstat(' 1 file changed, 1 insertion(+)\n')).toEqual({ added: 1, removed: 0 })
  expect(parseShortstat('')).toEqual({ added: 0, removed: 0 })
})

it('the cached status is read once inside the window and again after it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'workmate-status-'))
  let clock = 1_000_000
  const first = readGitStatusCached(dir, () => clock)
  expect(readGitStatusCached(dir, () => clock)).toBe(first)
  clock += 10_000
  expect(readGitStatusCached(dir, () => clock)).not.toBe(first)
  expect(await first).toEqual({ branch: null, added: 0, removed: 0, ahead: null, behind: null })
})

it('reads ahead and behind from rev-list, null for anything else', () => {
  expect(parseAheadBehind('2\t5\n')).toEqual({ ahead: 2, behind: 5 })
  expect(parseAheadBehind('')).toEqual({ ahead: null, behind: null })
})

async function git(cwd: string, ...args: string[]): Promise<void> {
  const result = await runGit(cwd, ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], 20_000)
  if (!result.ok) {
    throw new Error(`git ${args.join(' ')}: ${result.stderr}`)
  }
}

it('counts the commits to push, and the ones to pull after a fetch', async () => {
  const root = mkdtempSync(join(tmpdir(), 'workmate-sync-'))
  const origin = join(root, 'origin.git')
  const mine = join(root, 'mine')
  const theirs = join(root, 'theirs')
  await git(root, 'init', '--bare', '-b', 'main', origin)
  await git(root, 'clone', origin, mine)
  await git(mine, 'commit', '--allow-empty', '-m', 'one')
  await git(mine, 'push', '-u', 'origin', 'HEAD:main')
  await git(root, 'clone', origin, theirs)
  await git(theirs, 'commit', '--allow-empty', '-m', 'theirs')
  await git(theirs, 'push')
  await git(mine, 'commit', '--allow-empty', '-m', 'mine')

  expect(await readGitStatus(mine)).toMatchObject({ branch: 'main', ahead: 1, behind: 0 })
  expect(await fetchUpstream(mine)).toBe(true)
  expect(await readGitStatus(mine)).toMatchObject({ ahead: 1, behind: 1 })

  await git(mine, 'switch', '-c', 'local-only')
  expect(await readGitStatus(mine)).toMatchObject({
    branch: 'local-only',
    ahead: null,
    behind: null,
  })

  // As a ticket worktree starts: git makes origin/main the upstream, which is nothing to pull into the ticket.
  await git(mine, 'branch', 'MDP-1', 'origin/main')
  await git(theirs, 'commit', '--allow-empty', '-m', 'more')
  await git(theirs, 'push')
  await git(mine, 'switch', 'MDP-1')
  await fetchUpstream(mine)
  expect(await readGitStatus(mine)).toMatchObject({ branch: 'MDP-1', ahead: null, behind: null })
  // Pushed without -u: counted against its own branch on the remote.
  await git(mine, 'push', 'origin', 'MDP-1')
  await git(mine, 'commit', '--allow-empty', '-m', 'ticket')
  expect(await readGitStatus(mine)).toMatchObject({ ahead: 1, behind: 0 })
}, 30_000)

it("counts a sub-task's lines from its parent's branch, not the parent's own", async () => {
  const root = mkdtempSync(join(tmpdir(), 'workmate-subtask-'))
  const origin = join(root, 'origin.git')
  const mine = join(root, 'mine')
  const commit = async (file: string, text: string): Promise<void> => {
    writeFileSync(join(mine, file), text)
    await git(mine, 'add', '.')
    await git(mine, 'commit', '-m', file)
  }
  await git(root, 'init', '--bare', '-b', 'main', origin)
  await git(root, 'clone', origin, mine)
  await commit('base.txt', 'base\n')
  await git(mine, 'push', 'origin', 'HEAD:main')
  await git(mine, 'switch', '-c', 'MDP-100')
  await commit('parent.txt', '1\n2\n3\n')
  await git(mine, 'push', 'origin', 'MDP-100')
  await git(mine, 'fetch', 'origin')
  await git(mine, 'switch', '-c', 'MDP-101')
  await commit('child.txt', 'one\n')

  expect(await readGitStatus(mine)).toMatchObject({ branch: 'MDP-101', added: 4 })
  await git(mine, 'config', 'branch.MDP-101.parentTicket', 'MDP-100')
  expect(await readGitStatus(mine)).toMatchObject({ branch: 'MDP-101', added: 1 })
})

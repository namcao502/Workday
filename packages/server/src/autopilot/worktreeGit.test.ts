import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { runGit } from '../workspace/git.js'
import { isClean, isSettled, readWorktree } from './worktreeGit.js'

async function git(cwd: string, ...args: string[]): Promise<void> {
  const result = await runGit(cwd, ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], 20_000)
  if (!result.ok) {
    throw new Error(`git ${args.join(' ')}: ${result.stderr}`)
  }
}

it('reads the branch state, a dirty tree, and whether the work is pushed', async () => {
  const root = mkdtempSync(join(tmpdir(), 'workmate-wt-'))
  const origin = join(root, 'origin.git')
  const mine = join(root, 'mine')
  await git(root, 'init', '--bare', '-b', 'main', origin)
  await git(root, 'clone', origin, mine)
  writeFileSync(join(mine, 'a.txt'), 'one')
  await git(mine, 'add', 'a.txt')
  await git(mine, 'commit', '-m', 'one')
  await git(mine, 'push', '-u', 'origin', 'HEAD:main')

  expect(await isSettled(mine)).toBe(true)
  await git(mine, 'commit', '--allow-empty', '-m', 'two')
  const state = await readWorktree(mine)
  expect(state).toMatchObject({ ahead: 1, behind: 0 })
  expect(state.head).toMatch(/^[0-9a-f]{40}$/)
  expect(state.lastCommitAt).toBeGreaterThan(0)
  expect(await isSettled(mine)).toBe(false)

  expect(await isClean(mine)).toBe(true)
  writeFileSync(join(mine, 'b.txt'), 'untracked')
  expect(await isClean(mine)).toBe(true)
  writeFileSync(join(mine, 'a.txt'), 'changed')
  expect(await isClean(mine)).toBe(false)
}, 30_000)

it('a new ticket branch that follows origin/main has nothing to pull or push', async () => {
  const root = mkdtempSync(join(tmpdir(), 'workmate-wt-'))
  const origin = join(root, 'origin.git')
  const mine = join(root, 'mine')
  await git(root, 'init', '--bare', '-b', 'main', origin)
  await git(root, 'clone', origin, mine)
  await git(mine, 'commit', '--allow-empty', '-m', 'one')
  await git(mine, 'push', '-u', 'origin', 'HEAD:main')
  await git(mine, 'switch', '-c', 'MDP-1', '--track', 'origin/main')
  await git(mine, 'commit', '--allow-empty', '-m', 'two')
  expect(await readWorktree(mine)).toMatchObject({ ahead: null, behind: null })
  expect(await isSettled(mine)).toBe(false)
}, 30_000)

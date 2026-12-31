import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { beforeEach, expect, it } from 'vitest'
import { readSourceVersion } from './sourceVersion.js'
import { runGit } from './workspace/git.js'

const BUILT = new Date('2026-12-01T10:00:00Z')
const BEFORE = new Date('2026-12-01T09:00:00Z')
const AFTER = new Date('2026-12-01T11:00:00Z')

let root = ''

function put(path: string, text: string, time = BEFORE): void {
  const file = join(root, path)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text)
  utimesSync(file, time, time)
}

function lock(packages: Record<string, unknown>): string {
  return JSON.stringify({ packages })
}

async function git(...args: string[]): Promise<void> {
  const identity = ['-c', 'user.name=t', '-c', 'user.email=t@example.com']
  const result = await runGit(root, [...identity, ...args], 20_000)
  expect(result.stderr === '' || result.ok).toBe(true)
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'workmate-source-'))
  await git('init', '-b', 'main')
  for (const name of ['core', 'server', 'client']) {
    put(`packages/${name}/src/a.ts`, '')
  }
  put('packages/server/dist/main.js', '', BUILT)
  put('packages/client/dist/index.html', '', BUILT)
  put('package-lock.json', lock({ 'node_modules/a': { version: '1.0.0' } }))
  put('node_modules/.package-lock.json', lock({ 'node_modules/a': { version: '1.0.0' } }))
})

it('is null outside a clone', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'workmate-bundled-'))
  expect(await readSourceVersion(dir)).toBeNull()
})

it('reports nothing missing for a built clone without an upstream', async () => {
  expect(await readSourceVersion(root)).toEqual({
    dir: root,
    release: null,
    unbuilt: false,
    packagesBehind: 0,
    commitsBehind: null,
    fetchedAt: null,
  })
})

it('is unbuilt when a source changed after the build, but not for a test file', async () => {
  put('packages/client/src/a.test.tsx', '', AFTER)
  expect((await readSourceVersion(root))?.unbuilt).toBe(false)
  put('packages/client/src/deep/b.tsx', '', AFTER)
  expect((await readSourceVersion(root))?.unbuilt).toBe(true)
})

it('counts packages of another version or missing, not workspace links or optional ones', async () => {
  put(
    'package-lock.json',
    lock({
      '': { name: 'root' },
      'packages/core': { version: '1.0.0' },
      'node_modules/@workmate/core': { resolved: 'packages/core', link: true },
      'node_modules/a': { version: '1.0.1' },
      'node_modules/missing': { version: '1.0.0' },
      'node_modules/for-linux': { version: '1.0.0', optional: true },
    }),
  )
  expect((await readSourceVersion(root))?.packagesBehind).toBe(2)
})

it('names the last release and the commits since, not another kind of tag', async () => {
  await git('commit', '--allow-empty', '-m', 'one')
  await git('tag', 'v0.1.3')
  expect((await readSourceVersion(root))?.release).toEqual({ version: '0.1.3', commitsSince: 0 })
  await git('commit', '--allow-empty', '-m', 'two')
  await git('tag', 'backup')
  expect((await readSourceVersion(root))?.release).toEqual({ version: '0.1.3', commitsSince: 1 })
})

it('counts the commits the upstream branch has and this clone has not', async () => {
  await git('commit', '--allow-empty', '-m', 'one')
  await git('checkout', '-b', 'upstream')
  await git('commit', '--allow-empty', '-m', 'two')
  await git('checkout', 'main')
  await git('branch', '--set-upstream-to=upstream')
  put('.git/FETCH_HEAD', 'x', BUILT)
  const source = await readSourceVersion(root)
  expect(source?.commitsBehind).toBe(1)
  expect(source?.fetchedAt).toBe(BUILT.toISOString())
})

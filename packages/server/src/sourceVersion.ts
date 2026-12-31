import type { SourceVersion } from '@workmate/core'
import { existsSync } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { isRecord } from './jsonFile.js'
import { runGit } from './workspace/git.js'

const GIT_TIMEOUT_MS = 10_000
const RELEASE = /^v(.+)-(\d+)-g[0-9a-f]+$/ // v0.1.3-29-g5ae00e4
const TEST_FILE = /\.test\.tsx?$/

// Each build output with the packages whose sources go into it.
const BUILDS = [
  { output: ['server', 'dist', 'main.js'], packages: ['core', 'server'] },
  { output: ['client', 'dist', 'index.html'], packages: ['core', 'client'] },
] as const

async function modifiedAt(file: string): Promise<number | null> {
  try {
    return (await stat(file)).mtimeMs
  } catch {
    return null // not there, or replaced while this reads
  }
}

async function newestSource(sourceDir: string): Promise<number> {
  const entries = await readdir(sourceDir, { recursive: true, withFileTypes: true })
  const files = entries.filter((entry) => entry.isFile() && !TEST_FILE.test(entry.name))
  const times = await Promise.all(
    files.map((entry) => modifiedAt(join(entry.parentPath, entry.name))),
  )
  return times.reduce<number>((newest, time) => Math.max(newest, time ?? 0), 0)
}

async function isUnbuilt(root: string): Promise<boolean> {
  const checks = BUILDS.map(async ({ output, packages }) => {
    const [builtAt, ...sources] = await Promise.all([
      modifiedAt(join(root, 'packages', ...output)),
      ...packages.map((name) => newestSource(join(root, 'packages', name, 'src'))),
    ])
    return builtAt === null || sources.some((time) => time > builtAt)
  })
  return (await Promise.all(checks)).includes(true)
}

async function readPackages(file: string): Promise<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(await readFile(file, 'utf8'))
  const packages = isRecord(parsed) ? parsed['packages'] : null
  return isRecord(packages) ? packages : {}
}

// npm writes what it installed to node_modules/.package-lock.json, in the shape of the lock file.
async function countPackagesBehind(root: string): Promise<number> {
  const [wanted, installed] = await Promise.all([
    readPackages(join(root, 'package-lock.json')),
    readPackages(join(root, 'node_modules', '.package-lock.json')),
  ])
  return Object.entries(wanted).filter(([path, entry]) => {
    if (!path.includes('node_modules/') || !isRecord(entry) || entry['link'] === true) {
      return false
    }
    const present = installed[path]
    // npm leaves out an optional package made for another system.
    return isRecord(present)
      ? present['version'] !== entry['version']
      : entry['optional'] !== true && entry['devOptional'] !== true
  }).length
}

async function countCommitsBehind(root: string): Promise<number | null> {
  const result = await runGit(
    root,
    ['--no-optional-locks', 'rev-list', '--count', 'HEAD..@{u}'],
    GIT_TIMEOUT_MS,
  )
  return result.ok ? Number(result.stdout.trim()) : null
}

async function lastRelease(root: string): Promise<SourceVersion['release']> {
  const result = await runGit(
    root,
    ['--no-optional-locks', 'describe', '--tags', '--long', '--match', 'v[0-9]*'],
    GIT_TIMEOUT_MS,
  )
  const [, version, commits] = RELEASE.exec(result.stdout.trim()) ?? []
  return version === undefined ? null : { version, commitsSince: Number(commits) }
}

async function lastFetch(root: string): Promise<string | null> {
  try {
    const { size, mtime } = await stat(join(root, '.git', 'FETCH_HEAD'))
    return size === 0 ? null : mtime.toISOString() // git empties it first, so a failed fetch leaves it empty
  } catch {
    return null
  }
}

// Null when the server does not run from a clone. Never fetches: the desktop shell does, every few hours.
export async function readSourceVersion(root: string): Promise<SourceVersion | null> {
  if (!existsSync(join(root, '.git'))) {
    return null
  }
  const [unbuilt, packagesBehind, commitsBehind, fetchedAt, release] = await Promise.all([
    isUnbuilt(root),
    countPackagesBehind(root),
    countCommitsBehind(root),
    lastFetch(root),
    lastRelease(root),
  ])
  return { dir: root, release, unbuilt, packagesBehind, commitsBehind, fetchedAt }
}

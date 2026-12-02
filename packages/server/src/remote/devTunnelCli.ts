import { execFile } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { isRecord } from '../jsonFile.js'
import { spawnTunnelProcess, type SpawnTunnel } from './tunnelSupervisor.js'

export interface CliResult {
  readonly code: number | null
  readonly stdout: string
  readonly stderr: string
}

// Resolves on any exit code; rejects only when the binary cannot run (ENOENT) or times out.
export type RunCli = (path: string, args: readonly string[]) => Promise<CliResult>

export interface DevTunnelCli {
  readonly path: string
  readonly run: RunCli
  readonly spawn: SpawnTunnel
}

export interface DeviceCode {
  readonly code: string
  readonly url: string
}

// Carries the last line the CLI printed, for the tunnelDetail-style message.
export class DevTunnelError extends Error {}

const RUN_TIMEOUT_MS = 60_000
const HOST_WAIT_MS = 30_000
const HEADER_FLAGS = ['--host-header', 'unchanged', '--origin-header', 'unchanged'] as const
const LOGGED_IN = /Logged in as (\S+) using/
const DEVICE_LINE = /open the page (\S+) and enter the code (\S+)/
const BROWSER_LINE = /Connect via browser: https:\/\/([^\s/]+)/
const WINGET_PREFIX = 'Microsoft.devtunnel_'

const runWithExecFile: RunCli = (path, args) =>
  new Promise((resolve, reject) => {
    execFile(
      path,
      [...args],
      { timeout: RUN_TIMEOUT_MS, windowsHide: true },
      (error, stdout, stderr) => {
        if (error !== null && (typeof error.code !== 'number' || error.killed)) {
          reject(new Error(error.message, { cause: error }))
          return
        }
        resolve({ code: error === null ? 0 : (error.code as number), stdout, stderr })
      },
    )
  })

export function createDevTunnelCli(path: string): DevTunnelCli {
  return { path, run: runWithExecFile, spawn: spawnTunnelProcess }
}

// The newest WinGet install, else "devtunnel" on PATH.
export function defaultDevTunnelPath(env: NodeJS.ProcessEnv): string {
  const local = env['LOCALAPPDATA']
  if (local === undefined || local === '') {
    return 'devtunnel'
  }
  const packages = join(local, 'Microsoft', 'WinGet', 'Packages')
  let newest: { path: string; time: number } | null = null
  try {
    for (const name of readdirSync(packages)) {
      const exe = join(packages, name, 'devtunnel.exe')
      if (name.startsWith(WINGET_PREFIX) && existsSync(exe)) {
        const time = statSync(exe).mtimeMs
        if (newest === null || time > newest.time) {
          newest = { path: exe, time }
        }
      }
    }
  } catch {
    // no WinGet packages folder: fall through to PATH
  }
  return newest === null ? 'devtunnel' : newest.path
}

function lastLine(text: string): string | null {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
  return lines.at(-1) ?? null
}

async function runChecked(cli: DevTunnelCli, args: readonly string[]): Promise<string> {
  const result = await cli.run(cli.path, args)
  if (result.code !== 0) {
    const detail = lastLine(result.stderr) ?? lastLine(result.stdout)
    throw new DevTunnelError(detail ?? `devtunnel ${args[0] ?? ''} failed`)
  }
  return result.stdout
}

// False when the binary cannot be started; any exit code means it exists.
export async function cliFound(cli: DevTunnelCli): Promise<boolean> {
  try {
    await cli.run(cli.path, ['--version'])
    return true
  } catch {
    return false
  }
}

export async function signedInAccount(cli: DevTunnelCli): Promise<string | null> {
  const result = await cli.run(cli.path, ['user', 'show'])
  return LOGGED_IN.exec(result.stdout)?.[1] ?? null
}

// Output can start with a first-run banner; the JSON begins at the first brace.
function parseJson(text: string): unknown {
  const start = text.indexOf('{')
  return start < 0 ? null : (JSON.parse(text.slice(start)) as unknown)
}

function readTunnelId(stdout: string): string {
  const root = parseJson(stdout)
  const tunnel = isRecord(root) ? root['tunnel'] : null
  const id = isRecord(tunnel) ? tunnel['tunnelId'] : null
  if (typeof id !== 'string' || id === '') {
    throw new DevTunnelError('devtunnel create returned no tunnel id')
  }
  return id
}

// Hosts the tunnel for a moment: only a running host prints its public URL.
function readPublicHost(cli: DevTunnelCli, tunnelId: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const host = cli.spawn(cli.path, ['host', tunnelId], { ...process.env })
    let last: string | null = null
    let settled = false
    const finish = (publicHost: string | null, failure: string): void => {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(timer)
      host.kill()
      if (publicHost === null) {
        reject(new DevTunnelError(last ?? failure))
      } else {
        resolve(publicHost)
      }
    }
    const timer = setTimeout(() => {
      finish(null, 'devtunnel host did not print a public URL')
    }, HOST_WAIT_MS)
    host.onOutput((line) => {
      last = line.trim() === '' ? last : line.trim()
      const found = BROWSER_LINE.exec(line)?.[1]
      if (found !== undefined) {
        finish(found, '')
      }
    })
    host.onError(() => {
      finish(null, 'devtunnel could not be started')
    })
    host.onExit(() => {
      finish(null, 'devtunnel host exited early')
    })
  })
}

// Deletes what it created when a later step fails, then throws the last CLI line.
export async function createTunnel(
  cli: DevTunnelCli,
  port: number,
): Promise<{ tunnelId: string; publicHost: string }> {
  const created = await runChecked(cli, [
    'create',
    '--json',
    '--expiration',
    '30d',
    ...HEADER_FLAGS,
  ])
  const tunnelId = readTunnelId(created)
  try {
    await runChecked(cli, [
      'port',
      'create',
      tunnelId,
      '-p',
      String(port),
      '--json',
      ...HEADER_FLAGS,
    ])
    return { tunnelId, publicHost: await readPublicHost(cli, tunnelId) }
  } catch (error) {
    await cli.run(cli.path, ['delete', tunnelId, '--force']).catch(() => undefined)
    throw error
  }
}

// Resolves true when the login process exits 0; onCode gets the device code once printed.
export function startLogin(
  cli: DevTunnelCli,
  onCode: (code: DeviceCode) => void,
): Promise<boolean> {
  return new Promise((resolve) => {
    const login = cli.spawn(cli.path, ['user', 'login', '-d'], { ...process.env })
    login.onOutput((line) => {
      const match = DEVICE_LINE.exec(line)
      if (match?.[1] !== undefined && match[2] !== undefined) {
        onCode({ url: match[1], code: match[2] })
      }
    })
    login.onError(() => {
      resolve(false)
    })
    login.onExit((code) => {
      resolve(code === 0)
    })
  })
}

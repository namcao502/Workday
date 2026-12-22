import { execFile } from 'node:child_process'

const VERSION_TIMEOUT_MS = 30_000
const INSTALL_TIMEOUT_MS = 5 * 60_000

// Resolves with stdout; rejects when the command fails or times out.
export type RunClaude = (args: readonly string[], timeoutMs: number) => Promise<string>

export function claudeRunner(
  executable: () => string,
  env: () => Readonly<Record<string, string>>,
): RunClaude {
  return (args, timeoutMs) =>
    new Promise((resolve, reject) => {
      execFile(
        executable(),
        [...args],
        { timeout: timeoutMs, windowsHide: true, env: env() },
        (error, stdout, stderr) => {
          if (error === null) {
            resolve(stdout)
          } else {
            reject(new Error(stderr === '' ? error.message : stderr, { cause: error }))
          }
        },
      )
    })
}

// Installs one exact Claude Code version; true once the executable the sessions start is that version.
export function createClaudeUpdater(
  run: RunClaude,
  logError: (message: string, error: unknown) => void,
): (version: string) => Promise<boolean> {
  const isInstalled = async (version: string): Promise<boolean> =>
    (await run(['--version'], VERSION_TIMEOUT_MS)).trim().split(' ')[0] === version
  const update = async (version: string): Promise<boolean> => {
    try {
      if (await isInstalled(version)) {
        return true
      }
      await run(['install', version], INSTALL_TIMEOUT_MS)
      if (await isInstalled(version)) {
        return true
      }
      // A claudeExecutable from the settings is not the one `claude install` replaces.
      logError(
        `Claude Code ${version} was installed, but the sessions use another executable`,
        null,
      )
    } catch (error: unknown) {
      logError(`Updating Claude Code to ${version} failed`, error)
    }
    return false
  }
  // One at a time: sessions refused together share the first one's install.
  let queue: Promise<unknown> = Promise.resolve()
  return (version) => {
    const result = queue.then(() => update(version))
    queue = result
    return result
  }
}

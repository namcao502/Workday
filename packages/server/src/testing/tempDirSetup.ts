// Vitest globalSetup for core, server and client: every temp folder a test makes lands in one folder per run,
// removed when the run ends. Tests that forgot their own cleanup left ~12,000 folders in %TEMP% (2026-12).
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const TEMP_VARIABLES = ['TEMP', 'TMP', 'TMPDIR'] as const

export function setup(): () => void {
  const runDir = mkdtempSync(join(tmpdir(), 'workmate-test-run-'))
  const previous = TEMP_VARIABLES.map((name) => [name, process.env[name]] as const)
  // The workers start after this and inherit the environment, so os.tmpdir() points here in every test.
  for (const name of TEMP_VARIABLES) {
    process.env[name] = runDir
  }
  return () => {
    for (const [name, value] of previous) {
      if (value === undefined) {
        Reflect.deleteProperty(process.env, name)
      } else {
        process.env[name] = value
      }
    }
    // A file a child process still holds is left behind rather than failing the run.
    rmSync(runDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
  }
}

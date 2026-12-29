import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

// The app was called Workday until 2026-12: its folder is used until it is renamed, so no data goes missing.
function named(parent: string, name: string, oldName: string): string {
  const folder = join(parent, name)
  const old = join(parent, oldName)
  return !existsSync(folder) && existsSync(old) ? old : folder
}

// WORKMATE_DATA_DIR wins; else %APPDATA%\Workmate on Windows, $XDG_DATA_HOME/workmate elsewhere.
export function resolveDataDir(
  environment: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string {
  const override = environment['WORKMATE_DATA_DIR']
  if (override !== undefined && override !== '') {
    return override
  }
  if (platform === 'win32') {
    const appData = environment['APPDATA']
    return named(
      appData !== undefined && appData !== '' ? appData : join(homedir(), 'AppData', 'Roaming'),
      'Workmate',
      'Workday',
    )
  }
  const dataHome = environment['XDG_DATA_HOME']
  return named(
    dataHome !== undefined && dataHome !== '' ? dataHome : join(homedir(), '.local', 'share'),
    'workmate',
    'workday',
  )
}

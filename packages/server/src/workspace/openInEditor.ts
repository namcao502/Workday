import { spawn } from 'node:child_process'
import { isClaudeSessionVariable } from '@workmate/core'

export interface EditorCommand {
  readonly file: string
  readonly args: readonly string[]
  readonly env: Readonly<Record<string, string>>
  // True for a console program (the cmd.exe shim): no console flashes. A GUI program given it opens hidden.
  readonly hideWindow: boolean
}

export type SpawnEditor = (command: EditorCommand) => Promise<void>

const TARGET_VARIABLE = 'WORKMATE_VSCODE_TARGET'

function targetVariable(index: number): string {
  return index === 0 ? TARGET_VARIABLE : `${TARGET_VARIABLE}_${String(index)}`
}

// `code` is a batch shim, so Windows goes through cmd.exe; each path rides in a variable
// because cmd expands %NAME% on its line. A folder and a file of it open in one window.
export function vsCodeCommand(
  targets: readonly string[],
  isWindows: boolean,
  source: Readonly<Record<string, string | undefined>>,
): EditorCommand {
  const kept = Object.entries(source).filter(
    (entry): entry is [string, string] =>
      entry[1] !== undefined && !isClaudeSessionVariable(entry[0]),
  )
  const env = Object.fromEntries(kept)
  if (isWindows) {
    return {
      file: 'cmd.exe',
      args: ['/c', 'code', ...targets.map((_, index) => `"%${targetVariable(index)}%"`)],
      env: {
        ...env,
        ...Object.fromEntries(targets.map((target, index) => [targetVariable(index), target])),
      },
      hideWindow: true,
    }
  }
  return { file: 'code', args: [...targets], env, hideWindow: true }
}

// Explorer with the file selected, or the folder itself. Explorer reads its own line, so the path is quoted
// verbatim; a Windows path cannot hold a quote.
export function explorerCommand(
  target: string,
  isFile: boolean,
  source: Readonly<Record<string, string | undefined>>,
): EditorCommand {
  const env = Object.fromEntries(
    Object.entries(source).filter(
      (entry): entry is [string, string] =>
        entry[1] !== undefined && !isClaudeSessionVariable(entry[0]),
    ),
  )
  return {
    file: 'explorer.exe',
    args: [isFile ? `/select,"${target}"` : `"${target}"`],
    env,
    hideWindow: false,
  }
}

export const spawnEditor: SpawnEditor = (command) =>
  new Promise((resolve, reject) => {
    const child = spawn(command.file, [...command.args], {
      env: { ...command.env },
      stdio: 'ignore',
      detached: true,
      windowsHide: command.hideWindow,
      windowsVerbatimArguments: true,
    })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })

// A failed spawn is logged and reported as false; the caller never sees the error.
export async function openInVsCode(
  targets: readonly string[],
  deps: {
    readonly isWindows: boolean
    readonly environment: Readonly<Record<string, string | undefined>>
    readonly spawn: SpawnEditor
    readonly logError: (message: string, error: unknown) => void
  },
): Promise<boolean> {
  try {
    await deps.spawn(vsCodeCommand(targets, deps.isWindows, deps.environment))
    return true
  } catch (error: unknown) {
    deps.logError('Opening VS Code failed', error)
    return false
  }
}

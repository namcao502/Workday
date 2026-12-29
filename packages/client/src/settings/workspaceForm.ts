import type { WorkspaceConfig } from '@workmate/core'

const DEFAULT_AUTO_CLEANUP_DAYS = 3

export interface WorkspaceForm {
  readonly devRepoPath: string
  readonly siblingRepoGlob: string
  readonly startPrompt: string
  readonly autoStartTickets: boolean
  readonly autoCleanup: boolean
  readonly autoCleanupDays: number // kept while the switch is off, so turning it back on restores it
  readonly claudeExecutable: string
  readonly localOnlyPaths: string // one path per line
}

export function formFromWorkspace(workspace: WorkspaceConfig): WorkspaceForm {
  return {
    devRepoPath: workspace.devRepoPath ?? '',
    siblingRepoGlob: workspace.siblingRepoGlob ?? '',
    startPrompt: workspace.startPrompt ?? '',
    autoStartTickets: workspace.autoStartTickets,
    autoCleanup: workspace.autoCleanupDays !== null,
    autoCleanupDays: workspace.autoCleanupDays ?? DEFAULT_AUTO_CLEANUP_DAYS,
    claudeExecutable: workspace.claudeExecutable ?? '',
    localOnlyPaths: workspace.localOnlyPaths.join('\n'),
  }
}

function textOrNull(text: string): string | null {
  const trimmed = text.trim()
  return trimmed === '' ? null : trimmed
}

export function workspaceFromForm(form: WorkspaceForm): WorkspaceConfig {
  return {
    devRepoPath: textOrNull(form.devRepoPath),
    siblingRepoGlob: textOrNull(form.siblingRepoGlob),
    startPrompt: textOrNull(form.startPrompt),
    autoStartTickets: form.autoStartTickets,
    autoCleanupDays: form.autoCleanup ? form.autoCleanupDays : null,
    claudeExecutable: textOrNull(form.claudeExecutable),
    localOnlyPaths: form.localOnlyPaths
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== ''),
  }
}

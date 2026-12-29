import type { AgentCommand, AgentModel } from '@workmate/core'

export type CommandGroupId = 'yours' | 'plugins' | 'claude'

export interface CommandGroup {
  readonly id: CommandGroupId
  readonly commands: readonly AgentCommand[]
}

// The session settings have a control for these, or they only do something in a terminal.
const LEFT_OUT: ReadonlySet<string> = new Set([
  'model',
  'effort',
  'compact',
  'clear',
  'resume',
  'fast', // billed apart from the plan, the chat so far included: not to be one click away
  'color',
  'focus',
  'heapdump',
])
const GONE = /^\(removed\)|^renamed to /i

function groupOf(command: AgentCommand): CommandGroupId {
  if (command.builtin) {
    return 'claude'
  }
  return command.name.includes(':') ? 'plugins' : 'yours'
}

// The commands to offer as buttons, the user's own first. Every typed word must be in the name or the description.
export function commandGroups(
  commands: readonly AgentCommand[],
  search: string,
): readonly CommandGroup[] {
  const words = search
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word !== '')
  const offered = commands.filter(({ name, description }) => {
    const text = `${name} ${description}`.toLowerCase()
    return (
      !LEFT_OUT.has(name) &&
      !name.startsWith('__') &&
      !GONE.test(description) &&
      words.every((word) => text.includes(word))
    )
  })
  const ids: readonly CommandGroupId[] = ['yours', 'plugins', 'claude']
  return ids
    .map((id) => ({ id, commands: offered.filter((command) => groupOf(command) === id) }))
    .filter((group) => group.commands.length !== 0)
}

// "claude-opus-5-6[1m]" and "claude-opus-5-6" are one model.
function bareId(model: string): string {
  return model.replace(/\[[^\]]*\]$/, '')
}

// The row for the model a session reports: the one picked, else a named row before "default" for the same model.
export function currentModel(
  models: readonly AgentModel[],
  model: string | null,
): AgentModel | null {
  if (model === null) {
    return null
  }
  const same = models.filter(
    (item) => item.resolved !== null && bareId(item.resolved) === bareId(model),
  )
  return (
    models.find((item) => item.value === model) ??
    same.find((item) => item.value !== 'default') ??
    same[0] ??
    // An older version: the next start runs the newest one of its family.
    models.find((item) => model.includes(`-${item.value}-`)) ??
    null
  )
}

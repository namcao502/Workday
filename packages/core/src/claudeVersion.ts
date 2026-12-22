const OUTDATED_STATUS = 426
const WANTED_VERSION = /claude-cli\/(\d+\.\d+\.\d+)(?![\w.-])/

const PINNED_MODEL = /^claude-(opus|sonnet|haiku|fable)-[^[]+(\[1m\])?$/

// "claude-opus-5-5" -> "opus", which Claude Code reads as the newest Opus; any other name stays as it is.
export function newestOfModel(model: string): string {
  const [, family, window = ''] = PINNED_MODEL.exec(model) ?? []
  return family === undefined ? model : `${family}${window}`
}

// The Claude Code version an API proxy asks for when it refuses the installed one; null for any other result.
export function requiredClaudeVersion(
  status: number | null | undefined,
  text: string,
): string | null {
  return status === OUTDATED_STATUS ? (WANTED_VERSION.exec(text)?.[1] ?? null) : null
}

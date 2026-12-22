const OUTDATED_STATUS = 426
const WANTED_VERSION = /claude-cli\/(\d+\.\d+\.\d+)(?![\w.-])/

// The Claude Code version an API proxy asks for when it refuses the installed one; null for any other result.
export function requiredClaudeVersion(
  status: number | null | undefined,
  text: string,
): string | null {
  return status === OUTDATED_STATUS ? (WANTED_VERSION.exec(text)?.[1] ?? null) : null
}

import type { AgentDecision, AgentToolCall } from '@workday/core'

// An automatic Teams analysis runs with no one watching: it may read, never change anything. The command
// patterns are a best effort against a mistaken or injected write, not a sandbox.

const READ_TOOLS: ReadonlySet<string> = new Set(['Read', 'Grep', 'Glob'])

const WRITE_COMMANDS: readonly RegExp[] = [
  /\bgit\s+(push|commit|reset|checkout|switch|restore|merge|rebase|pull|stash|clean|tag|am|apply|cherry-pick|revert|rm|mv|branch\s+-[dDmM])\b/,
  /(^|[\s;&|(])(rm|rmdir|del|mv|cp|mkdir|touch|chmod|chown|tee|dd|truncate|ln)\s/,
  /\bsed\s+(-\w*\s+)*-i/,
  // A redirect into a file; 2>&1 and >/dev/null only drop output.
  /(^|[^0-9&>])>>?(?!\s*(&|\/dev\/null\b))/,
  /\bcurl\b.*(\s-X\s*(POST|PUT|PATCH|DELETE)|\s--request\s+(POST|PUT|PATCH|DELETE)|\s(-d|-F|-T)\s|\s--(data|form|upload-file)[\w-]*)/i,
  /\b(Invoke-RestMethod|Invoke-WebRequest|irm|iwr)\b.*-Method\s+(Post|Put|Patch|Delete)/i,
  /\b(Remove-Item|Set-Content|Add-Content|Out-File|New-Item|Move-Item|Copy-Item|Rename-Item|Clear-Content)\b/i,
  /\b(npm|npx|pnpm|yarn|dotnet|pip|winget|choco)\s+(install|add|remove|uninstall|publish|update)\b/,
]

const DENIED =
  'Not allowed in an automatic Teams analysis: it only reads. Answer from what you can read.'

export function analysisDecision(call: AgentToolCall): AgentDecision {
  if (READ_TOOLS.has(call.toolName)) {
    return { kind: 'allow' }
  }
  const command = call.input['command']
  if (
    call.toolName === 'Bash' &&
    typeof command === 'string' &&
    !WRITE_COMMANDS.some((pattern) => pattern.test(command))
  ) {
    return { kind: 'allow' }
  }
  return { kind: 'deny', message: DENIED }
}

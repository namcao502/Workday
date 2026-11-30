import type { AgentToolCall } from '@workday/core'
import { describe, expect, it } from 'vitest'
import { analysisDecision } from './analysisToolPolicy.js'

function call(toolName: string, input: Record<string, unknown> = {}): AgentToolCall {
  return { id: 'c1', toolName, input, canAlwaysAllow: false }
}

function bash(command: string): AgentToolCall {
  return call('Bash', { command })
}

describe('analysisDecision', () => {
  it('allows the reading tools', () => {
    for (const name of ['Read', 'Grep', 'Glob']) {
      expect(analysisDecision(call(name, { file_path: 'C:/x.md' }))).toEqual({ kind: 'allow' })
    }
  })

  it('denies editing tools and any tool it does not know', () => {
    for (const name of ['Edit', 'Write', 'NotebookEdit', 'WebFetch', 'mcp__jira__update']) {
      expect(analysisDecision(call(name))).toMatchObject({ kind: 'deny' })
    }
  })

  it('allows a command that only reads', () => {
    for (const command of [
      'git log --oneline -5 2>/dev/null',
      'grep -rn "Redrop" src | head',
      'curl -sS -H "$ADO_AUTH_HEADER" "https://dev.azure.com/x/_apis/git/pullrequests/1/threads" 2>&1',
      'cat docs/MDP-1/plan.md',
    ]) {
      expect(analysisDecision(bash(command)), command).toEqual({ kind: 'allow' })
    }
  })

  it('denies a command that writes, pushes or sends', () => {
    for (const command of [
      'git push origin MDP-1',
      'git commit -am "x"',
      'git reset --hard',
      'rm -rf src',
      'echo hi > notes.md',
      'echo hi >> notes.md',
      "sed -i 's/a/b/' file.cs",
      'curl -X POST https://example.com',
      'curl --request PATCH https://example.com',
      'curl -d "a=1" https://example.com',
      'curl --data-binary @f https://example.com',
      'Invoke-RestMethod -Uri https://x -Method Post',
      'Remove-Item C:/x',
      'npm install left-pad',
    ]) {
      expect(analysisDecision(bash(command)), command).toMatchObject({ kind: 'deny' })
    }
  })
})

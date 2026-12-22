import { expect, it } from 'vitest'
import { requiredClaudeVersion } from './claudeVersion.js'

const OUTDATED =
  'API Error: 426 {"error":"Outdated Claude Code version detected. Please use version: claude-cli/2.1.355 (external, cli)"}'

it('reads the version a 426 asks for', () => {
  expect(requiredClaudeVersion(426, OUTDATED)).toBe('2.1.355')
})

it('ignores the same text without a 426, and a 426 that names no plain version', () => {
  expect(requiredClaudeVersion(null, OUTDATED)).toBeNull()
  expect(requiredClaudeVersion(undefined, OUTDATED)).toBeNull()
  expect(requiredClaudeVersion(426, 'Upgrade Required')).toBeNull()
  expect(requiredClaudeVersion(426, 'claude-cli/2.1.355-evil')).toBeNull()
})

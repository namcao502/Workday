import { expect, it } from 'vitest'
import { newestOfModel, requiredClaudeVersion } from './claudeVersion.js'

const OUTDATED =
  'API Error: 426 {"error":"Outdated Claude Code version detected. Please use version: claude-cli/2.1.355 (external, cli)"}'

it('turns a pinned model into its family, keeping the 1M window', () => {
  expect(newestOfModel('claude-opus-5-5')).toBe('opus')
  expect(newestOfModel('claude-haiku-4-5-20251001')).toBe('haiku')
  expect(newestOfModel('claude-opus-5-5[1m]')).toBe('opus[1m]')
  expect(newestOfModel('sonnet')).toBe('sonnet')
  expect(newestOfModel('my-gateway-model')).toBe('my-gateway-model')
})

it('reads the version a 426 asks for', () => {
  expect(requiredClaudeVersion(426, OUTDATED)).toBe('2.1.355')
})

it('ignores the same text without a 426, and a 426 that names no plain version', () => {
  expect(requiredClaudeVersion(null, OUTDATED)).toBeNull()
  expect(requiredClaudeVersion(undefined, OUTDATED)).toBeNull()
  expect(requiredClaudeVersion(426, 'Upgrade Required')).toBeNull()
  expect(requiredClaudeVersion(426, 'claude-cli/2.1.355-evil')).toBeNull()
})

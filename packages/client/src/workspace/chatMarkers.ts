import type { ChatMessage } from '@workmate/core'

// The prompt Claude Code sends itself after a compaction: the summary of the earlier conversation.
const COMPACT_SUMMARY_START = 'This session is being continued from a previous conversation'

export function isCompactSummary(message: ChatMessage): boolean {
  return (
    message.role === 'user' && (message.text ?? '').trimStart().startsWith(COMPACT_SUMMARY_START)
  )
}

// The line the server sends for an automatic Teams analysis (teamsAnalysis.ts, analysisLine).
const ANALYSIS_PROMPT =
  /^Read .*teams-tasks[\\/][^\\/]*-analysis-[^\\/]*\.md and do the analysis it asks for\.$/

export function isAnalysisPrompt(message: ChatMessage): boolean {
  return message.role === 'user' && ANALYSIS_PROMPT.test((message.text ?? '').trim())
}

// Claude Code writes this line itself when a turn is stopped.
export const INTERRUPT_MARKER = '[Request interrupted'

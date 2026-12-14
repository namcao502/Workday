// Colours a sent code block the way Teams' own composer does: highlight.js spans inside the message itself.
import { createRequire } from 'node:module'
import type { CodeHighlighter } from '@workday/core'

// The two calls used. highlight.js's own types pull the DOM lib into the server's program, which breaks Node's
// fetch and crypto types, so they are not imported.
interface HighlightJs {
  getLanguage(name: string): object | undefined
  highlight(code: string, options: { language: string; ignoreIllegals: boolean }): { value: string }
}

const hljs = createRequire(import.meta.url)('highlight.js') as unknown as HighlightJs

export const highlightCode: CodeHighlighter = (code, language) => {
  if (hljs.getLanguage(language) === undefined) {
    return null
  }
  return hljs.highlight(code, { language, ignoreIllegals: true }).value
}

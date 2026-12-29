// Colours a sent code block the way Teams' own composer does: highlight.js spans inside the message itself.
import { createRequire } from 'node:module'
import type { CodeHighlighter } from '@workmate/core'

// The two calls used. highlight.js's own types pull the DOM lib into the server's program, which breaks Node's
// fetch and crypto types, so they are not imported.
interface HighlightJs {
  getLanguage(name: string): object | undefined
  highlight(code: string, options: { language: string; ignoreIllegals: boolean }): { value: string }
}

const require = createRequire(import.meta.url)

// Loaded with the first code block: it registers every language, which would slow each start of the server.
// Node keeps the module, so later calls are free.
function loadHighlightJs(): HighlightJs {
  return require('highlight.js') as HighlightJs
}

export const highlightCode: CodeHighlighter = (code, language) => {
  const hljs = loadHighlightJs()
  if (hljs.getLanguage(language) === undefined) {
    return null
  }
  return hljs.highlight(code, { language, ignoreIllegals: true }).value
}

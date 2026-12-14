import { describe, expect, it } from 'vitest'
import { highlightCode } from './codeHighlight.js'

describe('highlightCode', () => {
  it('writes the hljs spans Teams shows its own SQL blocks with', () => {
    expect(highlightCode("ALTER TABLE dbo.T ADD X BIT; -- a < b\nEXEC x N'y'", 'sql')).toBe(
      '<span class="hljs-keyword">ALTER TABLE</span> dbo.T <span class="hljs-keyword">ADD</span> X BIT; <span class="hljs-comment">-- a &lt; b</span>\n<span class="hljs-keyword">EXEC</span> x N<span class="hljs-string">&#x27;y&#x27;</span>',
    )
  })

  it('gives null for a language highlight.js does not know', () => {
    expect(highlightCode('x', 'no-such-language')).toBeNull()
  })
})

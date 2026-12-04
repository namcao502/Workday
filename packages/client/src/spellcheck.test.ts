import { expect, it } from 'vitest'
import indexHtml from '../index.html?raw'

// The browser checks every field against its own dictionaries (only en-US in the desktop app), so Vietnamese is
// underlined throughout; spellcheck is inherited, so the root turns it off for every field.
it('the page turns spell checking off at the root, so Vietnamese is not marked as misspelled', () => {
  expect(indexHtml).toMatch(/<html [^>]*spellcheck="false"/)
})

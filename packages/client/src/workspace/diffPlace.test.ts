import { expect, it } from 'vitest'
import { diffPassage } from './diffPlace.js'
import type { DiffRow } from './diffRows.js'

function row(kind: DiffRow['kind'], oldLine: number | null, newLine: number | null): DiffRow {
  return { kind, text: `${kind} line`, oldLine, newLine, hiddenCount: 0 }
}

it('names the place by the new line numbers, or by the old ones for removed lines alone', () => {
  const removed = row('removed', 4, null)
  const added = row('added', null, 5)
  expect(diffPassage('src/a.ts', [added])).toEqual({ where: 'src/a.ts:5', text: 'added line' })
  expect(diffPassage('src/a.ts', [removed, added, row('context', 6, 7)])?.where).toBe(
    'src/a.ts:5-7',
  )
  expect(diffPassage('src/a.ts', [removed])?.where).toBe('src/a.ts:4 (removed)')
  expect(diffPassage('src/a.ts', [row('gap', null, null)])).toBeNull()
})

it('cuts a long passage', () => {
  const rows = Array.from({ length: 30 }, (_, index) => row('added', null, index + 1))
  const passage = diffPassage('a', rows)
  expect(passage?.where).toBe('a:1-30')
  expect(passage?.text.split('\n')).toHaveLength(21)
})

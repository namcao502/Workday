import { expect, it } from 'vitest'
import { diffRows, type DiffRow } from './diffRows.js'
import { foldUnchanged } from './foldRows.js'

function diffOf(length: number, changed: readonly number[]): readonly DiffRow[] {
  const lines = Array.from({ length }, (_, index) => `line ${String(index + 1)}`)
  const edited = lines.map((line, index) => (changed.includes(index + 1) ? `${line}!` : line))
  return diffRows({ kind: 'full', original: lines.join('\n'), modified: edited.join('\n') })
}

function shape(rows: readonly DiffRow[], opened: readonly number[] = []): readonly string[] {
  return foldUnchanged(rows, new Set(opened)).map(({ row }) =>
    row.kind === 'gap' ? `gap ${String(row.hiddenCount)}` : `${row.kind} ${row.text}`,
  )
}

it('keeps each change with three lines around it, and folds the rest', () => {
  expect(shape(diffOf(20, [10]))).toEqual([
    'gap 6',
    'context line 7',
    'context line 8',
    'context line 9',
    'removed line 10',
    'added line 10!',
    'context line 11',
    'context line 12',
    'context line 13',
    'gap 7',
  ])
})

it('an opened fold shows its lines, the others stay folded', () => {
  const rows = diffOf(20, [10])
  const fold = foldUnchanged(rows, new Set()).at(-1)
  expect(fold?.isFold).toBe(true)
  const opened = shape(rows, [fold?.source ?? -1])
  expect(opened[0]).toBe('gap 6')
  expect(opened.at(-1)).toBe('context line 20')
  expect(opened).toHaveLength(16)
})

it('changes close together share their context, and one line alone is not folded', () => {
  expect(shape(diffOf(12, [5, 9])).some((line) => line.startsWith('gap'))).toBe(false)
})

it('a new file, and a diff with no changed line, stay whole', () => {
  const added = diffRows({ kind: 'full', original: '', modified: 'a\nb\n' })
  expect(shape(added)).toEqual(['added a', 'added b'])
  expect(shape(diffOf(9, []))).toHaveLength(9)
})

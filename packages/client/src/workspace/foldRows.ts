import type { DiffRow } from './diffRows.js'

const CONTEXT_LINES = 3 // kept on each side of a change, as git and Azure DevOps do

export interface ShownRow {
  readonly row: DiffRow
  readonly source: number // its index in the whole diff; for a fold, that of the first line it hides
  readonly isFold: boolean // a click brings the hidden lines back
}

export function allRows(rows: readonly DiffRow[]): readonly ShownRow[] {
  return rows.map((row, source) => ({ row, source, isFold: false }))
}

// Only the changes and the lines around them; each longer unchanged run becomes one row, unless it was opened.
// A diff without any changed line stays whole: folded, it would show nothing.
export function foldUnchanged(
  rows: readonly DiffRow[],
  opened: ReadonlySet<number>,
): readonly ShownRow[] {
  const changes = rows.flatMap((row, index) =>
    row.kind === 'added' || row.kind === 'removed' ? [index] : [],
  )
  if (changes.length === 0) {
    return allRows(rows)
  }
  const near = new Set(
    changes.flatMap((index) =>
      Array.from({ length: 2 * CONTEXT_LINES + 1 }, (_, step) => index - CONTEXT_LINES + step),
    ),
  )
  const shown: ShownRow[] = []
  let index = 0
  while (index < rows.length) {
    let end = index
    while (rows[end]?.kind === 'context' && !near.has(end)) {
      end += 1
    }
    const hiddenCount = end - index
    // One hidden line would take the same room as the row that stands for it.
    if (hiddenCount > 1 && !opened.has(index)) {
      const row: DiffRow = { kind: 'gap', text: '', oldLine: null, newLine: null, hiddenCount }
      shown.push({ row, source: index, isFold: true })
      index = end
      continue
    }
    const stop = Math.max(end, index + 1)
    for (; index < stop; index += 1) {
      const row = rows[index]
      if (row !== undefined) {
        shown.push({ row, source: index, isFold: false })
      }
    }
  }
  return shown
}

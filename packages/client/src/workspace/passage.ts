import { t } from '../i18n.js'
import type { DiffRow } from './diffRows.js'

const MAX_LINES = 20 // the place says where the rest is

// A part of a file or a diff a note is about: where it is, for Claude to find, and its text.
export interface Passage {
  readonly where: string
  readonly text: string
}

function lineSpan(numbers: readonly number[]): string {
  const from = Math.min(...numbers)
  const to = Math.max(...numbers)
  return from === to ? String(from) : `${String(from)}-${String(to)}`
}

// The file as a note names it: two repos of a tab can hold the same path, so the repo comes with it then.
export function placeOf(
  groups: readonly { readonly id: string; readonly label: string }[],
  file: { readonly group: string; readonly path: string },
): string {
  const label = groups.find((group) => group.id === file.group)?.label
  return groups.length < 2 || label === undefined ? file.path : `[${label}] ${file.path}`
}

// Lines of a plain file, numbered from 1; picked are their indexes.
export function linePassage(
  file: string,
  lines: readonly string[],
  picked: readonly number[],
): Passage | null {
  return diffPassage(
    file,
    picked.flatMap((index): readonly DiffRow[] => {
      const text = lines[index]
      return text === undefined
        ? []
        : [{ kind: 'context', text, oldLine: null, newLine: index + 1, hiddenCount: 0 }]
    }),
  )
}

// The new file's line numbers; the old ones, said so, when only removed lines were picked. Null: no line at all.
export function diffPassage(file: string, rows: readonly DiffRow[]): Passage | null {
  const lines = rows.filter((row) => row.kind !== 'gap')
  const newNumbers = lines.flatMap((row) => (row.newLine === null ? [] : [row.newLine]))
  const oldNumbers = lines.flatMap((row) => (row.oldLine === null ? [] : [row.oldLine]))
  if (newNumbers.length === 0 && oldNumbers.length === 0) {
    return null
  }
  const where =
    newNumbers.length === 0
      ? `${file}:${lineSpan(oldNumbers)} (${t('workspace.removedLines')})`
      : `${file}:${lineSpan(newNumbers)}`
  const shown = lines.slice(0, MAX_LINES).map((row) => row.text)
  return { where, text: [...shown, ...(lines.length > MAX_LINES ? ['...'] : [])].join('\n') }
}

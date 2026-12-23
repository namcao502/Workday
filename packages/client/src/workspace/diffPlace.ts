import { t } from '../i18n.js'
import type { DiffRow } from './diffRows.js'

const MAX_LINES = 20 // the place says where the rest is

// A part of a diff a note is about: where it is, for Claude to find, and its lines.
export interface DiffPassage {
  readonly where: string
  readonly text: string
}

function lineSpan(numbers: readonly number[]): string {
  const from = Math.min(...numbers)
  const to = Math.max(...numbers)
  return from === to ? String(from) : `${String(from)}-${String(to)}`
}

// The new file's line numbers; the old ones, said so, when only removed lines were picked. Null: no line at all.
export function diffPassage(file: string, rows: readonly DiffRow[]): DiffPassage | null {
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

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useDiff } from '../api/useWorkspace.js'
import { t } from '../i18n.js'
import { SkeletonRows } from '../ui/Skeleton.js'
import { copyNewSide } from './diffCopy.js'
import { changeRuns, measureOverview } from './diffOverview.js'
import { highlightRows } from './diffHighlight.js'
import { languageOf } from '../ui/highlight.js'
import type { OverviewMark } from '../ui/OverviewRuler.js'
import { diffPassage } from './passage.js'
import { PassageNotes } from './PassageNotes.js'
import { diffRows } from './diffRows.js'
import { allRows, foldUnchanged } from './foldRows.js'
import type { Locate } from './SelectionQuote.js'

interface DiffViewProps {
  readonly tabId: string
  readonly group: string
  readonly path: string
  readonly place?: string // how a note names the file; the path, with its repo when the tab has several
  readonly session?: string | null // the Claude session a note goes to; without one, no notes
  readonly changesOnly?: boolean // folds the unchanged lines away from a change
  readonly jumpToChange?: boolean // opens at the first change; not when the reader's own place is restored
  readonly onOverview?: ((marks: readonly OverviewMark[]) => void) | undefined
}

const MARKS = { context: ' ', added: '+', removed: '-', gap: '' } as const

export function DiffView({
  tabId,
  group,
  path,
  place = path,
  session = null,
  changesOnly = false,
  jumpToChange = false,
  onOverview,
}: DiffViewProps): React.JSX.Element {
  const { data, isError } = useDiff(tabId, group, path)
  const table = useRef<HTMLTableElement>(null)
  const [opened, setOpened] = useState<ReadonlySet<number>>(new Set())
  const allDiffRows = useMemo(
    () => (data === undefined || data.kind === 'binary' ? [] : diffRows(data)),
    [data],
  )
  // Coloured before folding, so a comment that starts in a hidden line keeps its colour.
  const highlighted = useMemo(
    () => highlightRows(allDiffRows, languageOf(path)),
    [allDiffRows, path],
  )
  const shown = useMemo(
    () => (changesOnly ? foldUnchanged(allDiffRows, opened) : allRows(allDiffRows)),
    [allDiffRows, changesOnly, opened],
  )
  const rows = useMemo(() => shown.map((item) => item.row), [shown])
  const opening = useRef(true)
  useEffect(() => {
    if (!opening.current || rows.length === 0) {
      return
    }
    opening.current = false
    const first = changeRuns(rows)[0]
    const line = first === undefined ? undefined : table.current?.rows[first.start]
    if (jumpToChange && line !== undefined && typeof line.scrollIntoView === 'function') {
      line.scrollIntoView({ block: 'center' })
    }
  }, [rows, jumpToChange])

  // The lines a selection touches, whole: a note is about lines, however little of them was selected.
  const locate = useCallback<Locate>(
    (range) => {
      const lines = [...(table.current?.rows ?? [])]
      return diffPassage(
        place,
        rows.filter((_, index) => {
          const line = lines[index]
          return line !== undefined && range.intersectsNode(line)
        }),
      )
    },
    [place, rows],
  )

  // Re-measured on resize, since a narrower pane wraps more lines.
  useLayoutEffect(() => {
    const element = table.current
    if (onOverview === undefined || element === null) {
      return undefined
    }
    const runs = changeRuns(rows)
    const measure = (): void => {
      onOverview(measureOverview(element, runs))
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(element)
    return () => {
      observer?.disconnect()
      onOverview([])
    }
  }, [rows, onOverview])
  if (isError) {
    return <p className="text-sm text-danger">{t('workspace.couldNotLoadTheDiff')}</p>
  }
  if (data === undefined) {
    return <SkeletonRows label={t('workspace.loading')} rows={6} />
  }
  if (data.kind === 'binary') {
    return <p className="text-sm text-muted">{t('workspace.binaryOrTooLargeToShow')}</p>
  }
  return (
    <>
      <table
        ref={table}
        className={`diff-view${session === null ? '' : ' notable'}`}
        onCopy={copyNewSide}
      >
        <tbody>
          {shown.map(({ row, source, isFold }) =>
            row.kind === 'gap' ? (
              <tr key={source} className="diff-gap">
                <td colSpan={4}>
                  {isFold ? (
                    <button
                      type="button"
                      className="my-0.5 w-full cursor-pointer rounded bg-surface-secondary px-2 py-0.5 text-left hover:text-foreground"
                      onClick={() => {
                        setOpened(new Set([...opened, source]))
                      }}
                    >
                      {t('workspace.showUnchangedLines', { hiddenCount: String(row.hiddenCount) })}
                    </button>
                  ) : row.text === '' ? (
                    t('workspace.unchangedLines', { hiddenCount: String(row.hiddenCount) })
                  ) : (
                    row.text
                  )}
                </td>
              </tr>
            ) : (
              <tr key={source} className={`diff-${row.kind}`}>
                <td className="diff-number">{row.oldLine ?? ''}</td>
                <td className="diff-number">{row.newLine ?? ''}</td>
                <td className="diff-mark">{MARKS[row.kind]}</td>
                {/* highlightRows escapes the text; the only markup is highlight.js spans. */}
                <td
                  className="diff-text"
                  dangerouslySetInnerHTML={{ __html: highlighted[source] ?? '' }}
                />
              </tr>
            ),
          )}
        </tbody>
      </table>
      {session === null ? null : <PassageNotes session={session} target={table} locate={locate} />}
    </>
  )
}

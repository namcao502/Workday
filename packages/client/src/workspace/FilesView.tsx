import { ArrowsRotateRight } from '@gravity-ui/icons'
import { Button } from '@heroui/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useFileContent, useFiles, useRefreshTabFiles } from '../api/useWorkspace.js'
import { t } from '../i18n.js'
import { useKeptState } from '../useKeptState.js'
import { SkeletonRows } from '../ui/Skeleton.js'
import { CopyPath } from '../ui/CopyPath.js'
import { FindablePane } from '../ui/FindablePane.js'
import { SplitView } from '../ui/SplitView.js'
import { useStoredSplit } from '../ui/useStoredSplit.js'
import { Tip } from '../ui/Tip.js'
import { linePassage, placeOf } from './passage.js'
import { NoteCount, PassageNotes } from './PassageNotes.js'
import { PaneToolbar } from './paneToolbar.js'
import type { Locate } from './SelectionQuote.js'
import { ListToggleButton } from './ListToggleButton.js'
import { useReportFile } from './useReportFile.js'
import { useListPane } from './useListPane.js'
import { FileViewer } from './FileViewer.js'
import { GroupTrees, type FileRef } from './GroupTrees.js'
import type { OpenFileRequest } from './fileLinks.js'

interface FilesViewProps {
  readonly tabId: string
  readonly session?: string | null // the Claude session of the tab a note on a file goes to
  readonly request?: OpenFileRequest | null // a file link from the chat: open it, at its line
  readonly onFile?: ((file: FileRef | null) => void) | undefined // the file shown, for the VS Code button
}

const LIST_SHARE = 0.3
const LIST_MIN_PX = 200
const DOCS_GROUP = 'docs'
// plan.md / ticket.md at the root: ticket folders from before the docs moved into subfolders.
const DEFAULT_DOCS = ['plan/plan.md', 'ticket/ticket.md', 'plan.md', 'ticket.md']

function OpenFile({
  tabId,
  file,
  knownPaths,
  onSelect,
  line = null,
  place,
  session,
}: {
  readonly tabId: string
  readonly file: FileRef
  readonly knownPaths: readonly string[]
  readonly onSelect: (ref: FileRef) => void
  readonly line?: number | null // brought into view once the text is shown
  readonly place: string // how a note names the file
  readonly session: string | null
}): React.JSX.Element {
  const { data, isError } = useFileContent(tabId, file.group, file.path)
  const shown = useRef<HTMLDivElement>(null)
  const loaded = data !== undefined
  const text = data !== undefined && 'text' in data ? data.text : null
  // Source: the lines touched, by number. Rendered markdown has no line to name, so the file and the words do.
  const locate = useCallback<Locate>(
    (range) => {
      const lines = [...(shown.current?.querySelectorAll('.code-view .code-line') ?? [])]
      if (text !== null && lines.length !== 0) {
        const picked = lines.flatMap((item, index) => (range.intersectsNode(item) ? [index] : []))
        return linePassage(place, text.split(/\r?\n/), picked)
      }
      const words = window.getSelection()?.toString().trim() ?? ''
      return words === '' ? null : { where: place, text: words }
    },
    [place, text],
  )
  useEffect(() => {
    const target =
      line === null ? undefined : shown.current?.querySelectorAll('.code-number')[line - 1]
    if (loaded && target !== undefined && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ block: 'center' })
    }
  }, [loaded, line])
  if (isError) {
    return <p className="text-sm text-danger">{t('workspace.couldNotReadTheFile')}</p>
  }
  if (data === undefined) {
    return <SkeletonRows label={t('workspace.loading')} rows={6} />
  }
  return (
    <div ref={shown} className={session === null ? undefined : 'notable'}>
      <FileViewer
        tabId={tabId}
        group={file.group}
        path={file.path}
        content={data}
        knownPaths={knownPaths}
        onSelectPath={(path) => {
          onSelect({ group: file.group, path })
        }}
      />
      {session === null || text === null ? null : (
        <PassageNotes session={session} target={shown} locate={locate} />
      )}
    </div>
  )
}

export function FilesView({
  tabId,
  session = null,
  request = null,
  onFile,
}: FilesViewProps): React.JSX.Element {
  const { data } = useFiles(tabId)
  const { refresh, refreshing } = useRefreshTabFiles(tabId)
  const [picked, setChosen] = useKeptState<FileRef | null>(`files:${tabId}:chosen`, null)
  // A link is followed once: coming back to this view later keeps the file picked since.
  const [handled, setHandled] = useKeptState<number | null>(`files:${tabId}:request`, null)
  const [handledBefore] = useState(handled)
  const fresh = request !== null && request.id !== handled
  const chosen = fresh ? { group: request.group, path: request.path } : picked
  useEffect(() => {
    if (request !== null && request.id !== handled) {
      setChosen({ group: request.group, path: request.path })
      setHandled(request.id)
    }
  }, [request, handled])
  const split = useStoredSplit('files')
  const groups = data ?? []
  const docs = groups.find((group) => group.id === DOCS_GROUP)
  const defaultDoc = DEFAULT_DOCS.map((name) => docs?.paths.find((path) => path === name)).find(
    (path) => path !== undefined,
  )
  // A ticket opens on a docs file; a plain repo has none, so fall back to its README or first file.
  const firstGroup = groups.find((group) => group.paths.length !== 0)
  const firstFile =
    firstGroup?.paths.find((path) => /(^|\/)readme\.md$/i.test(path)) ?? firstGroup?.paths[0]
  const fallback =
    defaultDoc !== undefined
      ? { group: DOCS_GROUP, path: defaultDoc }
      : firstGroup !== undefined && firstFile !== undefined
        ? { group: firstGroup.id, path: firstFile }
        : null
  const selected = chosen ?? fallback
  useReportFile(selected, onFile)
  const pane = useListPane(split, selected !== null)
  const known = groups.find((group) => group.id === selected?.group)?.paths ?? []

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <PaneToolbar>
        <ListToggleButton pane={pane} />
        <Tip className="shrink-0" content={t('workspace.refresh')}>
          <Button
            isIconOnly
            variant="secondary"
            aria-label={t('workspace.refresh')}
            isDisabled={refreshing}
            onPress={() => {
              void refresh()
            }}
          >
            <ArrowsRotateRight />
          </Button>
        </Tip>
        {selected === null ? null : <CopyPath text={selected.path} />}
        {session === null ? null : <NoteCount session={session} />}
      </PaneToolbar>
      <SplitView
        className="flex-1"
        share={split.share ?? LIST_SHARE}
        onShareChange={split.setShare}
        hidden={pane.hidden}
        minPx={LIST_MIN_PX}
        left={
          <div className="min-h-0 flex-1 overflow-auto pr-2 [scrollbar-gutter:stable]">
            <GroupTrees
              view="files"
              tabId={tabId}
              groups={groups}
              selected={selected}
              onSelect={(ref) => {
                setChosen(ref)
                pane.picked()
              }}
              defaultOpen={false}
            />
            {groups.length === 0 ? (
              <p className="text-sm text-muted">{t('workspace.noFoldersYet')}</p>
            ) : null}
          </div>
        }
        right={
          <FindablePane
            scrollKey={
              selected === null ? undefined : `files:${tabId}:${selected.group}:${selected.path}`
            }
          >
            {selected === null ? null : (
              <div key={`${selected.group}:${selected.path}`} className="animate-fade-in">
                <OpenFile
                  tabId={tabId}
                  file={selected}
                  knownPaths={known}
                  onSelect={setChosen}
                  place={placeOf(groups, selected)}
                  session={session}
                  line={
                    request !== null &&
                    request.id !== handledBefore &&
                    request.group === selected.group &&
                    request.path === selected.path
                      ? request.line
                      : null
                  }
                />
              </div>
            )}
          </FindablePane>
        }
      />
    </div>
  )
}

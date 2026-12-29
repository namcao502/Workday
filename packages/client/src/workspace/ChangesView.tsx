import type { ChangeStatus } from '@workmate/core'
import {
  ArrowsExpandHorizontal,
  ArrowsRotateRight,
  ChevronDown,
  ChevronsCollapseVertical,
  ChevronUp,
} from '@gravity-ui/icons'
import { Button } from '@heroui/react'
import { useEffect, useMemo, useState } from 'react'
import { useChanges, useRefreshTabFiles } from '../api/useWorkspace.js'
import { t } from '../i18n.js'
import { hasKeptScroll } from '../ui/useKeptScroll.js'
import { useKeptState } from '../useKeptState.js'
import { CopyPath } from '../ui/CopyPath.js'
import { FindablePane } from '../ui/FindablePane.js'
import type { OverviewMark } from '../ui/OverviewRuler.js'
import { SplitView } from '../ui/SplitView.js'
import { useStoredSplit } from '../ui/useStoredSplit.js'
import { Tip } from '../ui/Tip.js'
import { placeOf } from './passage.js'
import { NoteCount } from './PassageNotes.js'
import { PaneToolbar } from './paneToolbar.js'
import { useChangesOnly } from './useChangesOnly.js'
import { ListToggleButton } from './ListToggleButton.js'
import { useReportFile } from './useReportFile.js'
import { useListPane } from './useListPane.js'
import { buildTree, treeOrder } from './buildTree.js'
import { DiffView } from './DiffView.js'
import { GroupTrees, type FileRef, type TreeGroup } from './GroupTrees.js'

const LIST_SHARE = 0.3
const LIST_MIN_PX = 200

interface ChangesViewProps {
  readonly tabId: string
  readonly session?: string | null // the Claude session of the tab a note on a diff goes to
  readonly chatHidden?: boolean
  readonly onFile?: ((file: FileRef | null) => void) | undefined // the file shown, for the VS Code button
  readonly onWide?: ((wide: boolean) => void) | undefined // absent where one pane shows at a time
}

function sameRef(a: FileRef | null, b: FileRef): boolean {
  return a !== null && a.group === b.group && a.path === b.path
}

function StepButton({
  label,
  icon,
  target,
  onGo,
}: {
  readonly label: string
  readonly icon: React.ReactNode
  readonly target: FileRef | undefined // absent at the end of the list
  readonly onGo: (ref: FileRef) => void
}): React.JSX.Element {
  return (
    <Tip className="shrink-0" content={label}>
      <Button
        isIconOnly
        size="sm"
        variant="ghost"
        aria-label={label}
        isDisabled={target === undefined}
        onPress={() => {
          if (target !== undefined) {
            onGo(target)
          }
        }}
      >
        {icon}
      </Button>
    </Tip>
  )
}

export function ChangesView({
  tabId,
  session = null,
  chatHidden = false,
  onWide,
  onFile,
}: ChangesViewProps): React.JSX.Element {
  const { data } = useChanges(tabId)
  const { refresh, refreshing } = useRefreshTabFiles(tabId)
  const [chosen, setChosen] = useKeptState<FileRef | null>(`changes:${tabId}:chosen`, null)
  const [overview, setOverview] = useState<readonly OverviewMark[]>([])
  const split = useStoredSplit('changes')
  const [changesOnly, setChangesOnly] = useChangesOnly()
  const groups = useMemo<readonly TreeGroup[]>(
    () =>
      (data ?? []).map((group) => ({
        id: group.id,
        label: group.label,
        paths: group.files.map((file) => file.path),
        error: group.error,
        statuses: new Map<string, ChangeStatus>(
          group.files.map((file) => [file.path, file.status]),
        ),
      })),
    [data],
  )
  const order = useMemo<readonly FileRef[]>(
    () =>
      groups.flatMap((group) =>
        treeOrder(buildTree(group.paths)).map((path) => ({ group: group.id, path })),
      ),
    [groups],
  )
  // A selection that left the change list falls back to the first file.
  const selected = order.find((ref) => sameRef(chosen, ref)) ?? order[0] ?? null
  useReportFile(selected, onFile)
  const pane = useListPane(split, selected !== null)
  const scrollKey =
    selected === null ? undefined : `changes:${tabId}:${selected.group}:${selected.path}`
  const at = order.findIndex((ref) => sameRef(selected, ref))
  const wide = chatHidden && split.hidden === 'left'

  useEffect(() => {
    function handleKey(event: KeyboardEvent): void {
      if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) {
        return
      }
      const next = order[at + (event.key === 'ArrowUp' ? -1 : 1)]
      if (next !== undefined) {
        event.preventDefault()
        setChosen(next)
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => {
      window.removeEventListener('keydown', handleKey)
    }
  }, [order, at])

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
        {order.length < 2 ? null : (
          <span className="flex shrink-0 items-center">
            <StepButton
              label={t('workspace.previousFile')}
              icon={<ChevronUp />}
              target={order[at - 1]}
              onGo={setChosen}
            />
            <span className="min-w-8 text-center text-xs text-muted tabular-nums">
              {`${String(at + 1)}/${String(order.length)}`}
            </span>
            <StepButton
              label={t('workspace.nextFile')}
              icon={<ChevronDown />}
              target={order[at + 1]}
              onGo={setChosen}
            />
          </span>
        )}
        {session === null ? null : <NoteCount session={session} />}
        {selected === null ? null : (
          <Tip
            className="shrink-0"
            content={changesOnly ? t('workspace.wholeFile') : t('workspace.changesOnly')}
          >
            <Button
              isIconOnly
              variant={changesOnly ? 'primary' : 'secondary'}
              aria-label={t('workspace.changesOnly')}
              aria-pressed={changesOnly}
              onPress={() => {
                setChangesOnly(!changesOnly)
              }}
            >
              <ChevronsCollapseVertical />
            </Button>
          </Tip>
        )}
        {selected === null || onWide === undefined ? null : (
          <Tip
            className="shrink-0"
            content={wide ? t('workspace.narrowDiff') : t('workspace.wideDiff')}
          >
            <Button
              isIconOnly
              variant={wide ? 'primary' : 'secondary'}
              aria-label={t('workspace.wideDiff')}
              aria-pressed={wide}
              onPress={() => {
                // The file list goes with the chat, and comes back with it.
                split.setHidden(wide ? 'none' : 'left')
                onWide(!wide)
              }}
            >
              <ArrowsExpandHorizontal />
            </Button>
          </Tip>
        )}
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
              view="changes"
              tabId={tabId}
              groups={groups}
              selected={selected}
              onSelect={(ref) => {
                setChosen(ref)
                pane.picked()
              }}
              defaultOpen
            />
            {/* A group git could not read is an error, not an empty list. */}
            {data === undefined ? null : groups.length === 0 ? (
              <p className="text-sm text-muted">{t('workspace.noFoldersYet')}</p>
            ) : order.length === 0 && groups.every((group) => group.error === null) ? (
              <p className="text-sm text-muted">{t('workspace.noChanges')}</p>
            ) : null}
          </div>
        }
        right={
          <FindablePane overview={overview} scrollKey={scrollKey}>
            {selected === null ? null : (
              <div key={`${selected.group}:${selected.path}`} className="animate-fade-in">
                <DiffView
                  tabId={tabId}
                  {...selected}
                  place={placeOf(groups, selected)}
                  session={session}
                  changesOnly={changesOnly}
                  jumpToChange={scrollKey !== undefined && !hasKeptScroll(scrollKey)}
                  onOverview={setOverview}
                />
              </div>
            )}
          </FindablePane>
        }
      />
    </div>
  )
}

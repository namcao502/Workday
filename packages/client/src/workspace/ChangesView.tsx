import type { ChangeStatus } from '@workday/core'
import { ArrowsRotateRight, LayoutSideContent } from '@gravity-ui/icons'
import { Button } from '@heroui/react'
import { useEffect, useMemo, useState } from 'react'
import { useChanges, useRefreshTabFiles } from '../api/useWorkspace.js'
import { t } from '../i18n.js'
import { CopyPath } from '../ui/CopyPath.js'
import { FindablePane } from '../ui/FindablePane.js'
import type { OverviewMark } from '../ui/OverviewRuler.js'
import { SplitView } from '../ui/SplitView.js'
import { useStoredSplit } from '../ui/useStoredSplit.js'
import { Tip } from '../ui/Tip.js'
import { PaneToolbar } from './paneToolbar.js'
import { useListPane } from './useListPane.js'
import { buildTree, treeOrder } from './buildTree.js'
import { DiffView } from './DiffView.js'
import { GroupTrees, type FileRef, type TreeGroup } from './GroupTrees.js'

const LIST_SHARE = 0.3
const LIST_MIN_PX = 200

interface ChangesViewProps {
  readonly tabId: string
}

function sameRef(a: FileRef | null, b: FileRef): boolean {
  return a !== null && a.group === b.group && a.path === b.path
}

export function ChangesView({ tabId }: ChangesViewProps): React.JSX.Element {
  const { data } = useChanges(tabId)
  const { refresh, refreshing } = useRefreshTabFiles(tabId)
  const [chosen, setChosen] = useState<FileRef | null>(null)
  const [overview, setOverview] = useState<readonly OverviewMark[]>([])
  const split = useStoredSplit('changes')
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
  const pane = useListPane(split, selected !== null)

  useEffect(() => {
    function handleKey(event: KeyboardEvent): void {
      if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) {
        return
      }
      const current = order.findIndex((ref) => sameRef(selected, ref))
      const next = order[current + (event.key === 'ArrowUp' ? -1 : 1)]
      if (next !== undefined) {
        event.preventDefault()
        setChosen(next)
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => {
      window.removeEventListener('keydown', handleKey)
    }
  }, [order, selected])

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <PaneToolbar>
        <Button
          isIconOnly
          className="shrink-0"
          variant="secondary"
          size="sm"
          aria-label={t('workspace.showOrHideTheFileList')}
          aria-pressed={pane.listShown}
          onPress={() => {
            pane.toggleList()
          }}
        >
          <LayoutSideContent />
        </Button>
        <Tip className="shrink-0" content={t('workspace.refresh')}>
          <Button
            isIconOnly
            variant="secondary"
            size="sm"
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
          <FindablePane overview={overview}>
            {selected === null ? null : (
              <div key={`${selected.group}:${selected.path}`} className="animate-fade-in">
                <DiffView tabId={tabId} {...selected} onOverview={setOverview} />
              </div>
            )}
          </FindablePane>
        }
      />
    </div>
  )
}

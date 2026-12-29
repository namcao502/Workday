import type { AppError, ChangeStatus } from '@workmate/core'
import { ChevronDown, ChevronRight } from '@gravity-ui/icons'
import { SearchField } from '@heroui/react'
import { useEffect, useMemo, useState } from 'react'
import { errorText } from '../errors.js'
import { t } from '../i18n.js'
import { useKeptState } from '../useKeptState.js'
import { FileTree, matchingPaths } from './FileTree.js'
import { Tip } from '../ui/Tip.js'

const FILTER_DELAY_MS = 150

export interface TreeGroup {
  readonly id: string
  readonly label: string
  readonly paths: readonly string[]
  readonly error: AppError | null
  readonly statuses?: ReadonlyMap<string, ChangeStatus>
}

export interface FileRef {
  readonly group: string
  readonly path: string
}

interface GroupTreesProps {
  readonly view: 'files' | 'changes' // the two views fold and filter on their own
  readonly tabId: string // with the group and a row's path, what its right-click menu acts on
  readonly groups: readonly TreeGroup[]
  readonly selected: FileRef | null
  readonly onSelect: (ref: FileRef) => void
  readonly defaultOpen: boolean
}

function GroupSection({
  view,
  tabId,
  group,
  selected,
  onSelect,
  defaultOpen,
  needle,
}: Omit<GroupTreesProps, 'groups'> & {
  readonly group: TreeGroup
  readonly needle: string
}): React.JSX.Element {
  const stateKey = `${view}:${tabId}:${group.id}`
  const selectedPath = selected?.group === group.id ? selected.path : null
  const select = useMemo(
    () => (path: string) => {
      onSelect({ group: group.id, path })
    },
    [group.id, onSelect],
  )
  const [folded, setCollapsed] = useKeptState(`${stateKey}:collapsed`, false)
  const collapsed = folded && needle === '' // a match is never hidden in a folded group
  const Chevron = collapsed ? ChevronRight : ChevronDown
  return (
    <section data-file-tab={tabId} data-file-group={group.id}>
      <h2 className="heading-sub mb-1 mt-2">
        <button
          type="button"
          className="list-row press-flat flex w-full items-center gap-1 px-1 py-0.5"
          aria-expanded={!collapsed}
          onClick={() => {
            setCollapsed(!collapsed)
          }}
        >
          <Chevron width={14} height={14} className="shrink-0" aria-hidden="true" />
          <Tip className="block min-w-0 truncate" content={group.label} whenTruncated>
            {group.label}
          </Tip>
        </button>
      </h2>
      {collapsed ? null : (
        <>
          {group.error === null ? null : (
            <p className="text-sm text-danger">{errorText(group.error)}</p>
          )}
          <FileTree
            stateKey={stateKey}
            paths={group.paths}
            selectedPath={selectedPath}
            onSelect={select}
            defaultOpen={defaultOpen}
            statuses={group.statuses}
            needle={needle}
          />
        </>
      )}
    </section>
  )
}

function useDebounced(value: string): string {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebounced(value)
    }, FILTER_DELAY_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [value])
  return debounced
}

// One filter over every group: while it is used, only the groups with a match show.
export function GroupTrees({ groups, ...rest }: GroupTreesProps): React.JSX.Element {
  const { view, tabId, onSelect } = rest
  const [filter, setFilter] = useKeptState(`${view}:${tabId}:filter`, '')
  const needle = useDebounced(filter.trim().toLowerCase())
  const shown =
    needle === ''
      ? groups
      : groups.filter((group) => matchingPaths(group.paths, needle).length !== 0)
  return (
    <div>
      {groups.every((group) => group.paths.length === 0) ? null : (
        <SearchField
          fullWidth
          aria-label={t('workspace.filterFiles')}
          value={filter}
          onChange={setFilter}
          onSubmit={() => {
            const [first] = shown
            const path = first === undefined ? undefined : matchingPaths(first.paths, needle)[0]
            if (first !== undefined && path !== undefined) {
              onSelect({ group: first.id, path })
            }
          }}
        >
          <SearchField.Group>
            <SearchField.SearchIcon />
            <SearchField.Input placeholder={t('workspace.filterFiles')} />
            <SearchField.ClearButton />
          </SearchField.Group>
        </SearchField>
      )}
      {shown.map((group) => (
        <GroupSection key={group.id} group={group} needle={needle} {...rest} />
      ))}
    </div>
  )
}

import type { AppError, ChangeStatus } from '@workday/core'
import { ChevronDown, ChevronRight } from '@gravity-ui/icons'
import { useMemo, useState } from 'react'
import { errorText } from '../errors.js'
import { FileTree } from './FileTree.js'
import { Tip } from '../ui/Tip.js'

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
  readonly tabId: string // with the group and a row's path, what its right-click menu acts on
  readonly groups: readonly TreeGroup[]
  readonly selected: FileRef | null
  readonly onSelect: (ref: FileRef) => void
  readonly defaultOpen: boolean
}

function GroupSection({
  tabId,
  group,
  selected,
  onSelect,
  defaultOpen,
}: Omit<GroupTreesProps, 'groups'> & { readonly group: TreeGroup }): React.JSX.Element {
  const selectedPath = selected?.group === group.id ? selected.path : null
  const select = useMemo(
    () => (path: string) => {
      onSelect({ group: group.id, path })
    },
    [group.id, onSelect],
  )
  const [collapsed, setCollapsed] = useState(false)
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
            paths={group.paths}
            selectedPath={selectedPath}
            onSelect={select}
            defaultOpen={defaultOpen}
            statuses={group.statuses}
          />
        </>
      )}
    </section>
  )
}

export function GroupTrees({ groups, ...rest }: GroupTreesProps): React.JSX.Element {
  return (
    <div>
      {groups.map((group) => (
        <GroupSection key={group.id} group={group} {...rest} />
      ))}
    </div>
  )
}

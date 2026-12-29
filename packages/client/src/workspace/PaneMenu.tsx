import { EllipsisVertical } from '@gravity-ui/icons'
import { Button, Dropdown } from '@heroui/react'
import { useAccess } from '../api/useMe.js'
import { openProjectInVsCode } from '../api/workspaceApi.js'
import { t } from '../i18n.js'
import { Tip } from '../ui/Tip.js'
import type { FileRef } from './GroupTrees.js'

export interface PaneMenuItem {
  readonly id: string
  readonly label: string // says what a press does now
  readonly disabled?: boolean
  readonly onPress: () => void
}

interface PaneMenuProps {
  readonly tabId: string
  readonly file: FileRef | null // the one shown: VS Code opens the project on it
  readonly items: readonly PaneMenuItem[]
}

// What a view of the left pane offers beside its content, behind one button.
export function PaneMenu({ tabId, file, items }: PaneMenuProps): React.JSX.Element | null {
  // VS Code opens on the PC, so a phone is not offered it.
  const isRemote = useAccess().mode === 'remote'
  const name = file?.path.split('/').at(-1)
  const vsCode: PaneMenuItem = {
    id: 'vscode',
    label:
      name === undefined
        ? t('workspace.openProjectInVsCode')
        : t('workspace.openProjectAndFileInVsCode', { name }),
    onPress: () => {
      void openProjectInVsCode(tabId, file)
    },
  }
  const all = isRemote ? items : [vsCode, ...items]
  if (all.length === 0) {
    return null
  }
  return (
    <Dropdown>
      <Tip className="flex shrink-0" content={t('workspace.moreActions')}>
        <Button isIconOnly variant="secondary" aria-label={t('workspace.moreActions')}>
          <EllipsisVertical />
        </Button>
      </Tip>
      <Dropdown.Popover placement="bottom end">
        <Dropdown.Menu
          aria-label={t('workspace.moreActions')}
          disabledKeys={all.filter((item) => item.disabled === true).map((item) => item.id)}
        >
          {all.map((item) => (
            <Dropdown.Item
              key={item.id}
              id={item.id}
              className="pointer-coarse:min-h-10"
              textValue={item.label}
              onAction={item.onPress}
            >
              {item.label}
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  )
}

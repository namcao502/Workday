import { LayoutSideContent } from '@gravity-ui/icons'
import { Button } from '@heroui/react'
import { t } from '../i18n.js'
import { useNarrow } from '../shell/useNarrow.js'
import { Tip } from '../ui/Tip.js'
import type { PaneMenuItem } from './PaneMenu.js'
import type { ListPane } from './useListPane.js'

// On a phone the way between the list and the file; on a PC only the way back to a hidden list (the menu hides it).
export function ListToggleButton({ pane }: { readonly pane: ListPane }): React.JSX.Element | null {
  const narrow = useNarrow()
  if (!narrow && pane.listShown) {
    return null
  }
  const label = pane.listShown ? t('workspace.hideTheFileList') : t('workspace.showTheFileList')
  return (
    <Tip className="shrink-0" content={label}>
      <Button isIconOnly variant="secondary" aria-label={label} onPress={pane.toggleList}>
        <LayoutSideContent />
      </Button>
    </Tip>
  )
}

// The same in the view's menu; a phone has the button.
export function useListMenuItem(pane: ListPane): readonly PaneMenuItem[] {
  const narrow = useNarrow()
  return narrow || !pane.listShown
    ? []
    : [{ id: 'list', label: t('workspace.hideTheFileList'), onPress: pane.toggleList }]
}

import { LayoutSideContent } from '@gravity-ui/icons'
import { Button } from '@heroui/react'
import { t } from '../i18n.js'
import { Tip } from '../ui/Tip.js'
import type { ListPane } from './useListPane.js'

// Hides or shows the file list of Changes and Files; the name says what a press does.
export function ListToggleButton({ pane }: { readonly pane: ListPane }): React.JSX.Element {
  const label = pane.listShown ? t('workspace.hideTheFileList') : t('workspace.showTheFileList')
  return (
    <Tip className="shrink-0" content={label}>
      <Button isIconOnly variant="secondary" aria-label={label} onPress={pane.toggleList}>
        <LayoutSideContent />
      </Button>
    </Tip>
  )
}

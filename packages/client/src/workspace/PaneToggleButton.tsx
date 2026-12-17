import { ChevronsLeft, ChevronsRight, LayoutColumns } from '@gravity-ui/icons'
import { Button } from '@heroui/react'
import { Tip } from '../ui/Tip.js'
import type { PaneToggle } from './paneToggle.js'

const ICONS = {
  hideLeft: ChevronsLeft,
  hideRight: ChevronsRight,
  showBoth: LayoutColumns,
} as const

// An icon with its name as the tooltip: the words took a line of their own in a narrow pane.
export function PaneToggleButton({
  toggle,
  className,
}: {
  readonly toggle: PaneToggle
  readonly className?: string
}): React.JSX.Element {
  const Icon = ICONS[toggle.kind]
  return (
    <Tip className={`shrink-0 ${className ?? ''}`} content={toggle.label}>
      <Button
        isIconOnly
        variant="secondary"
        size="sm"
        aria-label={toggle.label}
        onPress={toggle.onPress}
      >
        <Icon />
      </Button>
    </Tip>
  )
}

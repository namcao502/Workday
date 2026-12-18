import { Bars } from '@gravity-ui/icons'
import { Button } from '@heroui/react'
import { t } from '../i18n.js'
import { NoticeBell } from '../notices/NoticeBell.js'
import { ConnectionStatus } from './ConnectionStatus.js'
import { WindowControls } from './WindowControls.js'

interface TopBarProps {
  readonly onToggleMenu?: (() => void) | undefined // absent while the tab bar replaces the sidebar
  readonly slotRef: (element: HTMLDivElement | null) => void // where the page puts its title and actions
}

export function TopBar({ onToggleMenu, slotRef }: TopBarProps): React.JSX.Element {
  return (
    <header className="app-topbar relative flex h-14 shrink-0 items-center gap-3 pl-4 pr-5">
      {onToggleMenu === undefined ? null : (
        <Button
          isIconOnly
          variant="secondary"
          aria-label={t('shell.collapseOrExpandTheMenu')}
          onPress={onToggleMenu}
        >
          <Bars width={18} height={18} aria-hidden="true" />
        </Button>
      )}
      {/* Centered; "safe" falls back to the start when the actions overflow, so none is cut off on the left. */}
      <div ref={slotRef} className="flex min-w-0 flex-1 items-center justify-center-safe gap-4" />
      <ConnectionStatus />
      <NoticeBell />
      <WindowControls />
    </header>
  )
}

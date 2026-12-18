import { NoticeBell } from '../notices/NoticeBell.js'
import { ConnectionStatus } from './ConnectionStatus.js'
import { WindowControls } from './WindowControls.js'

interface TopBarProps {
  readonly slotRef: (element: HTMLDivElement | null) => void // where the page puts its title and actions
}

export function TopBar({ slotRef }: TopBarProps): React.JSX.Element {
  return (
    <header className="app-topbar relative flex h-14 shrink-0 items-center gap-3 pl-4 pr-5">
      {/* Centered; "safe" falls back to the start when the actions overflow, so none is cut off on the left. */}
      <div ref={slotRef} className="flex min-w-0 flex-1 items-center justify-center-safe gap-4" />
      <ConnectionStatus />
      <NoticeBell />
      <WindowControls />
    </header>
  )
}

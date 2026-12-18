import { NoticeBell } from '../notices/NoticeBell.js'
import { ConnectionStatus } from './ConnectionStatus.js'
import { WindowControls } from './WindowControls.js'

interface TopBarProps {
  readonly slotRef: (element: HTMLDivElement | null) => void // where the page puts its title and actions
}

export function TopBar({ slotRef }: TopBarProps): React.JSX.Element {
  return (
    // Two equal side columns center the slot on the whole bar; a flex row centered it left of the bell.
    <header className="app-topbar relative grid h-14 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3 px-5">
      <div />
      {/* "safe" falls back to the start when the actions overflow, so none is cut off on the left. */}
      <div ref={slotRef} className="flex min-w-0 items-center justify-center-safe gap-4" />
      <div className="flex items-center justify-end gap-3">
        <ConnectionStatus />
        <NoticeBell />
        <WindowControls />
      </div>
    </header>
  )
}

import { InboxButton } from '../inbox/InboxButton.js'
import { NoticeBell } from '../notices/NoticeBell.js'
import { ConnectionStatus } from './ConnectionStatus.js'

interface TopBarProps {
  readonly slotRef: (element: HTMLDivElement | null) => void // where the page puts its title and actions
}

export function TopBar({ slotRef }: TopBarProps): React.JSX.Element {
  return (
    // Two equal side columns center the slot on the whole bar; a flex row centered it left of the bell. A phone
    // has no width to spare for the balancing column: there the slot runs from the left edge to the bell.
    // Full screen on an iPhone (viewport-fit=cover) the status bar lies over the page's top: the bar starts below it.
    <header className="app-topbar relative grid h-[calc(3.5rem+env(safe-area-inset-top))] shrink-0 pt-[env(safe-area-inset-top)] grid-cols-[1fr_auto_1fr] items-center gap-3 px-5 max-[719px]:grid-cols-[minmax(0,1fr)_auto] max-[719px]:px-3">
      <div className="max-[719px]:hidden" />
      {/* "safe" falls back to the start when the actions overflow, so none is cut off on the left. */}
      <div
        ref={slotRef}
        className="flex min-w-0 items-center justify-center-safe gap-4 max-[719px]:justify-start"
      />
      <div className="flex items-center justify-end gap-3">
        <ConnectionStatus />
        <InboxButton />
        <NoticeBell />
      </div>
    </header>
  )
}

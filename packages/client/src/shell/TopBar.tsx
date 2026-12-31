import { InboxButton } from '../inbox/InboxButton.js'
import { NoticeBell } from '../notices/NoticeBell.js'
import { UpdatePill } from './UpdatePill.js'
import { ConnectionStatus } from './ConnectionStatus.js'

interface TopBarProps {
  readonly slotRef: (element: HTMLDivElement | null) => void // where the page puts its title and actions
}

export function TopBar({ slotRef }: TopBarProps): React.JSX.Element {
  return (
    // The page's title and actions from the left edge, the bell at the right one, the same on every page.
    // Full screen on an iPhone (viewport-fit=cover) the status bar lies over the page's top: the bar starts below it.
    <header className="app-topbar relative flex h-[calc(3.5rem+env(safe-area-inset-top))] shrink-0 items-center gap-3 px-6 pt-[env(safe-area-inset-top)] max-[719px]:px-3">
      <div ref={slotRef} className="flex min-w-0 flex-1 items-center gap-4" />
      <div className="flex shrink-0 items-center gap-3">
        <ConnectionStatus />
        <UpdatePill />
        <InboxButton />
        <NoticeBell />
      </div>
    </header>
  )
}

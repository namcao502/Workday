import { createContext, useContext } from 'react'
import { createPortal } from 'react-dom'

// The place in the pane's tab row where the shown view puts its buttons; null outside a pane.
export const PaneToolbarSlot = createContext<HTMLElement | null>(null)

// A view's buttons: in the pane's tab row when there is one, else in a row of their own above the view.
export function PaneToolbar({
  children,
}: {
  readonly children: React.ReactNode
}): React.JSX.Element {
  const slot = useContext(PaneToolbarSlot)
  if (slot === null) {
    return <div className="flex items-center gap-1 pb-1">{children}</div>
  }
  return createPortal(children, slot)
}

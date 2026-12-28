import { useAccess } from '../api/useMe.js'

// Settings only the PC may change: a paired phone reads them, but nothing in here takes a tap or the focus.
export function ReadOnlyArea({
  children,
}: {
  readonly children: React.ReactNode
}): React.JSX.Element {
  if (useAccess().mode !== 'remote') {
    return <>{children}</>
  }
  return (
    <div inert className="flex flex-col gap-3 opacity-60" data-testid="read-only">
      {children}
    </div>
  )
}

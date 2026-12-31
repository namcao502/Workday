import { useContext } from 'react'
import { createPortal } from 'react-dom'
import { useCompact } from '../shell/useNarrow.js'
import { HeaderSlotContext } from './HeaderSlot.js'

interface PageProps {
  readonly title: string
  readonly actions?: React.ReactNode // right of the title; a child with ml-auto goes to the far end
  readonly wide?: boolean // Board / Insights tables use the full width
  readonly phoneActionsBelow?: boolean // actions too wide for a phone's or tablet's top bar go to a row under it
  readonly className?: string
  readonly children: React.ReactNode
}

interface PageHeadingProps {
  readonly title: string
  readonly actions?: React.ReactNode
  readonly phoneActionsBelow?: boolean
  readonly hideTitle?: boolean // for screen readers only: the actions name the page themselves
}

// The title and actions sit in the TopBar when the shell provides a slot,
// else on a row of the page body. phoneActionsBelow keeps only the title up there below 1024px.
export function PageHeading({
  title,
  actions,
  phoneActionsBelow = false,
  hideTitle = false,
}: PageHeadingProps): React.JSX.Element {
  const slot = useContext(HeaderSlotContext)
  const compact = useCompact()
  const below = phoneActionsBelow && compact
  // A phone's bar has no room for both, and its highlighted tab already says which page this is.
  const titleClass = hideTitle
    ? 'sr-only'
    : `m-0 shrink-0 text-lg${below || actions === undefined ? '' : ' max-[719px]:sr-only'}`
  const titleElement = <h1 className={titleClass}>{title}</h1>
  if (slot === null) {
    return (
      <div className="flex items-center justify-between gap-3">
        {titleElement}
        {actions}
      </div>
    )
  }
  if (below) {
    return (
      <>
        {createPortal(titleElement, slot)}
        {actions}
      </>
    )
  }
  return createPortal(
    <>
      {titleElement}
      {actions === undefined ? null : (
        <div className="flex min-w-0 flex-1 items-center gap-2">{actions}</div>
      )}
    </>,
    slot,
  )
}

// A page body: a column of blocks under its heading.
export function Page({
  title,
  actions,
  wide,
  phoneActionsBelow,
  className,
  children,
}: PageProps): React.JSX.Element {
  const classes = [
    // pt-1 keeps a focused field's 2px outset ring off the scroll container's top edge, which clips it. A phone's
    // tab bar already leaves a gap below the page (Shell), so the page adds only a little.
    'mx-auto flex w-full flex-col gap-5 px-6 pb-8 pt-1 max-[719px]:px-4 max-[719px]:pb-2',
    wide === true ? '' : 'max-w-4xl',
    className ?? '',
  ]
  return (
    <section className={classes.filter((c) => c !== '').join(' ')}>
      <PageHeading title={title} actions={actions} phoneActionsBelow={phoneActionsBelow ?? false} />
      {children}
    </section>
  )
}

import { Skeleton } from './Skeleton.js'

// Placeholders shaped like the page they stand in for, so the layout does not jump when the data lands.
// Each keeps its label for screen readers, as SkeletonRows does.

const SURFACE = 'rounded-2xl bg-surface shadow-surface'
const LINE_WIDTHS: readonly string[] = ['w-5/6', 'w-2/3', 'w-3/4', 'w-1/2']

function widthAt(index: number): string {
  return LINE_WIDTHS[index % LINE_WIDTHS.length] ?? 'w-full'
}

function count(length: number): readonly number[] {
  return Array.from({ length }, (_, index) => index)
}

interface SkeletonLayoutProps {
  readonly label: string // read by screen readers in place of the shapes
}

interface SkeletonTableProps extends SkeletonLayoutProps {
  readonly rows?: number
  readonly columns?: number // short columns after the summary
}

// A table: a key pill, a summary that takes the room, then short columns (the board, the report).
export function SkeletonTable({
  label,
  rows = 6,
  columns = 4,
}: SkeletonTableProps): React.JSX.Element {
  return (
    <div className={`overflow-hidden ${SURFACE}`}>
      <span className="sr-only">{label}</span>
      <div className="flex items-center gap-4 px-3 py-2.5">
        <Skeleton className="h-3 w-16" />
        <div className="flex-1">
          <Skeleton className="h-3 w-24" />
        </div>
        {count(columns).map((column) => (
          <Skeleton key={column} className="h-3 w-12" />
        ))}
      </div>
      {count(rows).map((row) => (
        <div key={row} className="flex items-center gap-4 border-t border-separator px-3 py-3">
          <Skeleton className="h-7 w-20 rounded-full" />
          <div className="min-w-0 flex-1">
            <Skeleton className={`h-4 ${widthAt(row)}`} />
          </div>
          {count(columns).map((column) => (
            <Skeleton key={column} className="h-4 w-12" />
          ))}
        </div>
      ))}
    </div>
  )
}

interface SkeletonCountProps extends SkeletonLayoutProps {
  readonly count?: number
}

// The phone board: a card per ticket with its key, a two-line summary and a row of facts.
export function SkeletonTicketCards({
  label,
  count: cards = 4,
}: SkeletonCountProps): React.JSX.Element {
  return (
    <div className="flex flex-col gap-2">
      <span className="sr-only">{label}</span>
      {count(cards).map((card) => (
        <div key={card} className={`flex flex-col gap-2 p-3 ${SURFACE}`}>
          <div className="flex items-center justify-between">
            <Skeleton className="h-7 w-20 rounded-full" />
            <Skeleton className="size-7 rounded-lg" />
          </div>
          <Skeleton className="h-4 w-full" />
          <Skeleton className={`h-4 ${widthAt(card)}`} />
          <div className="flex gap-2">
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-3 w-12" />
            <Skeleton className="h-3 w-8" />
          </div>
        </div>
      ))}
    </div>
  )
}

interface SkeletonCardGridProps extends SkeletonCountProps {
  readonly lines?: number
}

// A grid of cards with a title and a few lines (the timesheet's days).
export function SkeletonCardGrid({
  label,
  count: cards = 5,
  lines = 3,
}: SkeletonCardGridProps): React.JSX.Element {
  return (
    <div className="flex flex-col gap-3">
      <span className="sr-only">{label}</span>
      <div className="flex items-center gap-2">
        <Skeleton className="h-8 w-8 rounded-lg" />
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-8 w-8 rounded-lg" />
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-3">
        {count(cards).map((card) => (
          <div key={card} className={`flex min-h-40 flex-col gap-3 p-4 ${SURFACE}`}>
            <div className="flex items-center justify-between">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-4 w-10" />
            </div>
            {count(lines).map((line) => (
              <Skeleton key={line} className={`h-4 ${widthAt(card + line)}`} />
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

// The report: a row of figure tiles, the chart, then the table.
export function SkeletonReport({ label }: SkeletonLayoutProps): React.JSX.Element {
  return (
    <div className="flex flex-col gap-4">
      <span className="sr-only">{label}</span>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))] gap-3">
        {count(4).map((tile) => (
          <div key={tile} className={`flex flex-col gap-2 px-4 py-3 ${SURFACE}`}>
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-7 w-12" />
          </div>
        ))}
      </div>
      <div className={`flex h-56 items-end gap-2 px-4 pb-4 pt-10 ${SURFACE}`}>
        {['h-1/3', 'h-2/3', 'h-1/2', 'h-full', 'h-3/4', 'h-1/4', 'h-2/3'].map((height, bar) => (
          <Skeleton key={bar} className={`flex-1 rounded-md ${height}`} />
        ))}
      </div>
      <SkeletonTable label="" rows={4} columns={5} />
    </div>
  )
}

interface SkeletonSectionsProps extends SkeletonLayoutProps {
  readonly sections?: number
}

// A settings pane: sections apart by a divider, each a title, a line of help and two fields.
export function SkeletonSections({
  label,
  sections = 2,
}: SkeletonSectionsProps): React.JSX.Element {
  return (
    <div className={`flex flex-col divide-y divide-[color:var(--default)] px-5 ${SURFACE}`}>
      <span className="sr-only">{label}</span>
      {count(sections).map((section) => (
        <div key={section} className="flex flex-col gap-3 py-5">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-3 w-72 max-w-full" />
          {count(2).map((field) => (
            <div key={field} className="flex flex-col gap-1.5 pt-1">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-9 w-full max-w-md rounded-lg" />
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

// The Workspace: the tab row, then the side pane and the session pane (stacked on a phone).
export function SkeletonPanes({ label }: SkeletonLayoutProps): React.JSX.Element {
  return (
    <div className="flex flex-col gap-3">
      <span className="sr-only">{label}</span>
      <Skeleton className="h-8 w-80 max-w-full rounded-lg" />
      <div className="flex gap-3 max-[719px]:flex-col">
        <div className={`flex w-72 flex-col gap-3 p-3 max-[719px]:w-full ${SURFACE}`}>
          {count(5).map((line) => (
            <Skeleton key={line} className={`h-4 ${widthAt(line)}`} />
          ))}
        </div>
        <div className={`flex min-h-[50vh] flex-1 flex-col gap-3 p-3 ${SURFACE}`}>
          <Skeleton className="h-8 w-60 rounded-lg" />
          <SkeletonChatBubbles count={3} />
        </div>
      </div>
    </div>
  )
}

// Alternating turns: the user's short bubble on the right, Claude's longer reply on the left.
function SkeletonChatBubbles({ count: turns }: { readonly count: number }): React.JSX.Element {
  return (
    <>
      {count(turns).map((turn) =>
        turn % 2 === 0 ? (
          <Skeleton
            key={turn}
            className={`ml-auto h-10 rounded-2xl ${turn % 4 === 0 ? 'w-1/2' : 'w-1/3'}`}
          />
        ) : (
          <div key={turn} className="flex w-5/6 flex-col gap-2">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-11/12" />
            <Skeleton className={`h-4 ${widthAt(turn)}`} />
          </div>
        ),
      )}
    </>
  )
}

export function SkeletonChat({ label, count: turns = 4 }: SkeletonCountProps): React.JSX.Element {
  return (
    <div className="flex flex-col gap-4">
      <span className="sr-only">{label}</span>
      <SkeletonChatBubbles count={turns} />
    </div>
  )
}

// A conversation: an avatar, the sender's name, then a line or two of text (Teams, notices).
export function SkeletonMessages({
  label,
  count: messages = 4,
}: SkeletonCountProps): React.JSX.Element {
  return (
    <div className="flex flex-col gap-4">
      <span className="sr-only">{label}</span>
      {count(messages).map((message) => (
        <div key={message} className="flex gap-3">
          <Skeleton className="size-8 shrink-0 rounded-full" />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Skeleton className="h-3 w-28" />
            <Skeleton className={`h-4 ${widthAt(message)}`} />
            {message % 2 === 0 ? <Skeleton className="h-4 w-1/2" /> : null}
          </div>
        </div>
      ))}
    </div>
  )
}

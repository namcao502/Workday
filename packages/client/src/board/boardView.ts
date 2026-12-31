import {
  matchesTicket,
  type BoardRow,
  type Suggestion,
  type TicketStage,
  type TodoGroup,
} from '@workmate/core'

// The views that list board rows; 'available' lists the epic's suggestions. To do is its own section on every view.
export type RowViewId = 'working' | 'done' | 'dismissed'
export type BoardViewId = 'available' | RowViewId

// Available sits between Working and Done, as in the WPF board.
export const VIEW_IDS: readonly BoardViewId[] = ['working', 'available', 'done', 'dismissed']

// The available count comes from the work view, which only the page knows.
export type ViewCounts = Readonly<Record<RowViewId, number>> & {
  readonly available?: number
}

export function viewOfRow(row: BoardRow): RowViewId {
  switch (row.section) {
    case 'new':
    case 'inProgress':
      return 'working'
    case 'done':
      return 'done'
    case 'dismissed':
      return 'dismissed'
  }
}

function filterRows(rows: readonly BoardRow[], search: string): readonly BoardRow[] {
  return rows.filter((row) => matchesTicket(row.ticket, search))
}

export function countViews(
  rows: readonly BoardRow[],
  search: string,
): Readonly<Record<RowViewId, number>> {
  const counts = { working: 0, done: 0, dismissed: 0 }
  for (const row of filterRows(rows, search)) {
    counts[viewOfRow(row)] += 1
  }
  return counts
}

// Same words rule as the board rows: every word in the key or summary.
export function filterSuggestions(
  items: readonly Suggestion[],
  search: string,
): readonly Suggestion[] {
  const words = search
    .split(/\s+/)
    .filter((word) => word.length !== 0)
    .map((word) => word.toLowerCase())
  return items.filter((item) => {
    const text = `${item.ticket.key} ${item.ticket.summary}`.toLowerCase()
    return words.every((word) => text.includes(word))
  })
}

function compareKeys(left: BoardRow, right: BoardRow): number {
  return left.ticket.key.localeCompare(right.ticket.key, 'en', { numeric: true })
}

// Earliest due first, undated tickets last.
function compareWorking(left: BoardRow, right: BoardRow): number {
  const leftDue = left.ticket.dueDate
  const rightDue = right.ticket.dueDate
  if (leftDue !== rightDue) {
    if (leftDue === null) {
      return 1
    }
    if (rightDue === null) {
      return -1
    }
    return leftDue < rightDue ? -1 : 1
  }
  return compareKeys(left, right)
}

// Most recently updated first; ISO instants compare as strings.
function compareRecent(left: BoardRow, right: BoardRow): number {
  const leftUpdated = left.ticket.updated ?? ''
  const rightUpdated = right.ticket.updated ?? ''
  if (leftUpdated !== rightUpdated) {
    return leftUpdated < rightUpdated ? 1 : -1
  }
  return compareKeys(left, right)
}

export function rowsForView(
  rows: readonly BoardRow[],
  view: RowViewId,
  search: string,
): readonly BoardRow[] {
  const inView = filterRows(rows, search).filter((row) => viewOfRow(row) === view)
  return view === 'working'
    ? familiesTogether([...inView].sort(compareWorking))
    : [...inView].sort(compareRecent)
}

// Sub-tasks of one parent, and the parent itself, follow the first of them.
function familiesTogether(rows: readonly BoardRow[]): readonly BoardRow[] {
  const familyOf = (row: BoardRow): string => row.ticket.parentKey ?? row.ticket.key
  return [...new Set(rows.map(familyOf))].flatMap((family) =>
    rows.filter((row) => familyOf(row) === family),
  )
}

// Who a Working ticket waits for, the user's own first.
export type RowGroupId = 'you' | 'notStarted' | 'reviewer' | 'deploy' | 'qc' | 'finished'

const GROUP_IDS: readonly RowGroupId[] = [
  'you',
  'notStarted',
  'reviewer',
  'deploy',
  'qc',
  'finished',
]

export interface RowGroup {
  readonly id: RowGroupId
  readonly rows: readonly BoardRow[]
  readonly status: BoardRow['ticket'] | null // a ticket with the status they all share, said once on the heading
}

function groupOf(row: BoardRow, stage: TicketStage | undefined): RowGroupId {
  if (row.section === 'new' || stage === undefined) {
    return 'notStarted'
  }
  return stage.waitsFor ?? 'finished'
}

// Null when nothing is known of their stages (another view, or no work data yet): the rows then stay one list.
export function groupRows(
  rows: readonly BoardRow[],
  stages: Readonly<Record<string, TicketStage>> | undefined,
): readonly RowGroup[] | null {
  if (stages === undefined || rows.every((row) => stages[row.ticket.key] === undefined)) {
    return null
  }
  return GROUP_IDS.flatMap((id) => {
    const members = rows.filter((row) => groupOf(row, stages[row.ticket.key]) === id)
    const [first] = members
    if (first === undefined) {
      return []
    }
    const isShared = members.every((row) => row.ticket.status === first.ticket.status)
    return [{ id, rows: members, status: isShared ? first.ticket : null }]
  })
}

// The current view when it has hits, else the first view that does.
export function pickViewWithHits(counts: ViewCounts, current: BoardViewId): BoardViewId {
  if ((counts[current] ?? 0) !== 0) {
    return current
  }
  return VIEW_IDS.find((view) => (counts[view] ?? 0) !== 0) ?? current
}

// Only a Working ticket is urgent; Done and Dismissed rows never take the color.
export function dueUrgencyOf(row: BoardRow): BoardRow['dueUrgency'] {
  return viewOfRow(row) === 'working' ? row.dueUrgency : 'none'
}

export function etaUrgencyOf(row: BoardRow): BoardRow['etaUrgency'] {
  return viewOfRow(row) === 'working' ? row.etaUrgency : 'none'
}

// Search keeps whole groups: a group stays when its key, summary or a review title holds every word.
export function filterGroups(
  groups: readonly TodoGroup[],
  rows: readonly BoardRow[],
  search: string,
): readonly TodoGroup[] {
  const words = search
    .split(/\s+/)
    .filter((word) => word.length !== 0)
    .map((word) => word.toLowerCase())
  if (words.length === 0) {
    return groups
  }
  const summaries = new Map(rows.map((row) => [row.ticket.key, row.ticket.summary]))
  return groups.filter((group) => {
    const reviewTitles = group.items.map((item) =>
      item.kind === 'prReview' ? item.review.title : '',
    )
    const key = group.ticketKey ?? ''
    const text = [key, summaries.get(key) ?? '', ...reviewTitles].join(' ').toLowerCase()
    return words.every((word) => text.includes(word))
  })
}

const MINUTE_MS = 60_000
const LATE_AFTER_POLLS = 2

// The automatic check missed two runs (the server stopped polling or sleeps): the time shows orange.
export function isPollLate(lastPollAt: string, pollMinutes: number, now: Date): boolean {
  return now.getTime() - Date.parse(lastPollAt) > LATE_AFTER_POLLS * pollMinutes * MINUTE_MS
}

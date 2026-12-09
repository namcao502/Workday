export interface Ticket {
  readonly key: string
  readonly summary: string
  readonly dueDate: string | null // "YYYY-MM-DD"
  readonly eta: string | null
  readonly devPriority: number | null
  readonly status: string | null
  readonly statusCategory: string | null
  readonly statusCategoryChangedAt: string | null // ISO; when Jira last moved it between To Do, In Progress and Done
  readonly issueType: string | null
  readonly timeSpentSeconds: number | null
  readonly updated: string | null
  readonly parentKey: string | null
  readonly linkedKeys: readonly string[] // keys of Jira issue links, Jira's order
}

export type DueUrgency = 'none' | 'dueSoon' | 'overdue'
export type DevPriorityLevel = 'none' | 'top' | 'high' | 'normal'

// Due today or within this many days counts as due soon.
const DUE_SOON_DAYS = 2
const MILLISECONDS_PER_DAY = 86_400_000
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

// Day number of a "YYYY-MM-DD" date, or null when it is not a real calendar date.
function dayNumberOf(date: string): number | null {
  const match = DATE_PATTERN.exec(date)
  if (match === null) {
    return null
  }
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const milliseconds = Date.UTC(year, month - 1, day)
  const parsed = new Date(milliseconds)
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return null
  }
  return milliseconds / MILLISECONDS_PER_DAY
}

// The statusCategory key Jira sends ("new" / "indeterminate" / "done"), not the display name.
export function isStatusDone(ticket: Ticket): boolean {
  return ticket.statusCategory?.toLowerCase() === 'done'
}

export function devPriorityLevel(devPriority: number | null): DevPriorityLevel {
  if (devPriority === null) {
    return 'none'
  }
  if (devPriority <= 1) {
    return 'top'
  }
  return devPriority <= 2 ? 'high' : 'normal'
}

// A ticket Jira already finished is never flagged, whatever the date.
function dateUrgency(ticket: Ticket, date: string | null, today: string): DueUrgency {
  if (isStatusDone(ticket) || date === null) {
    return 'none'
  }
  const day = dayNumberOf(date)
  const todayDay = dayNumberOf(today)
  if (day === null || todayDay === null) {
    return 'none'
  }
  if (day < todayDay) {
    return 'overdue'
  }
  return day - todayDay <= DUE_SOON_DAYS ? 'dueSoon' : 'none'
}

export function dueUrgency(ticket: Ticket, today: string): DueUrgency {
  return dateUrgency(ticket, ticket.dueDate, today)
}

// The ETA is the developer's own promise: a passed one is late work just as a passed due date is.
export function etaUrgency(ticket: Ticket, today: string): DueUrgency {
  return dateUrgency(ticket, ticket.eta, today)
}

// Field-by-field equality, like a C# record: every Jira change (even a comment, via `updated`) counts.
export function ticketEquals(left: Ticket, right: Ticket): boolean {
  return (
    left.key === right.key &&
    left.summary === right.summary &&
    left.dueDate === right.dueDate &&
    left.eta === right.eta &&
    left.devPriority === right.devPriority &&
    left.status === right.status &&
    left.statusCategory === right.statusCategory &&
    left.issueType === right.issueType &&
    left.timeSpentSeconds === right.timeSpentSeconds &&
    left.updated === right.updated &&
    left.parentKey === right.parentKey &&
    left.linkedKeys.length === right.linkedKeys.length &&
    left.linkedKeys.every((key, index) => key === right.linkedKeys[index])
  )
}

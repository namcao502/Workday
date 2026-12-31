import type { AutopilotAction } from './autopilot.js'
import type { WaitReason } from './claudeAttention.js'
import type { ChatRequest } from './agentRequests.js'
import type { ScanOutcome } from './api.js'
import type { PrVote } from './prTracking.js'
import type { TicketField } from './ticket/ticketChanges.js'
import type { WeekReviewItem } from './timesheet/weekReview.js'
import { coreText, type CoreTextKey, type TextParams } from './i18n/text.js'

export type NoticeTopic =
  | 'claude'
  | 'pr'
  | 'jira'
  | 'teams'
  | 'teamsMention'
  | 'suggestions'
  | 'knowledge'
  | 'log'
  | 'other'
export type NoticeTone = 'info' | 'success' | 'error'

export type WaitRequest = Pick<ChatRequest, 'id' | 'toolName' | 'detail'>

export type NoticeEvent =
  | {
      readonly type: 'claudeWait'
      readonly subject: string
      readonly wait: WaitReason
      readonly request?: WaitRequest // the tool a permission is asked for
    }
  | {
      readonly type: 'prMerged' | 'prBuildFailed' | 'prConflicted'
      readonly key: string
      readonly branch: string
    }
  | {
      readonly type: 'prComments'
      readonly key: string
      readonly branch: string
      readonly count: number
    }
  | {
      readonly type: 'prVote'
      readonly key: string
      readonly branch: string
      readonly vote: PrVote
    }
  | { readonly type: 'prReviewRequested'; readonly author: string; readonly title: string }
  // The ticket's open PRs whose source fell behind the target: time for pr-refresh. branch: "BE main".
  | {
      readonly type: 'prBehind'
      readonly key: string
      readonly prs: readonly { readonly branch: string; readonly behind: number }[]
    }
  | { readonly type: 'devMerged'; readonly key: string }
  | { readonly type: 'deployed'; readonly key: string; readonly moved: boolean }
  | { readonly type: 'deployFailed'; readonly key: string; readonly pipeline: string }
  | {
      readonly type: 'movedToReadyToTest' | 'alreadyPastReadyToTest' | 'ticketMissing'
      readonly key: string
    }
  | { readonly type: 'transitionFailed'; readonly key: string; readonly status: string }
  | { readonly type: 'scanBad'; readonly outcome: ScanOutcome }
  | { readonly type: 'suggestionsUrgent'; readonly keys: readonly string[] }
  | {
      readonly type: 'teamsMessage'
      readonly key: string
      readonly title: string
      readonly sender: string
      readonly mention: boolean
    }
  | { readonly type: 'qcBugFixed'; readonly key: string; readonly parentKey: string }
  | { readonly type: 'newTickets'; readonly keys: readonly string[] }
  | {
      readonly type: 'qcBugLogged'
      readonly key: string
      readonly parentKey: string
      readonly summary: string
    }
  | {
      readonly type: 'ticketsDone' | 'ticketsReopened' | 'worktreesCleaned'
      readonly keys: readonly string[]
    }
  | { readonly type: 'ticketReturned'; readonly key: string; readonly status: string } // QC sent it back
  | { readonly type: 'autoStartFailed'; readonly key: string; readonly code: string }
  | { readonly type: 'dbReviewApproved'; readonly key: string; readonly approver: string }
  | {
      readonly type: 'ticketUpdated'
      readonly key: string
      readonly fields: readonly TicketField[]
      readonly changedBy: string | null
    }
  // The 18:00 run or the catch-up: kept entries wait for a retry, timedOut when the run hit its deadline.
  | {
      readonly type: 'logRun'
      readonly logged: number
      readonly kept: number
      readonly timedOut: boolean
    }
  | { readonly type: 'logReminder' }
  // The CLI's sign-in lapsed and took the tunnel down; the code signs it in again from any device.
  | { readonly type: 'devTunnelSignIn'; readonly url: string; readonly code: string }
  | { readonly type: 'weekReview'; readonly items: readonly WeekReviewItem[] }
  // The agent ran a git/branch action by itself, or asks before running it.
  | { readonly type: 'autopilotRan'; readonly key: string; readonly action: AutopilotAction }
  | { readonly type: 'autopilotAsked'; readonly key: string; readonly action: AutopilotAction }
  | { readonly type: 'autopilotFailed'; readonly key: string; readonly action: AutopilotAction }
  // Several at once: one notice for the lot, the dialog lists them.
  | { readonly type: 'autopilotRanMany'; readonly keys: readonly string[] }
  | { readonly type: 'autopilotAskedMany'; readonly keys: readonly string[] }

export type NoticeTarget =
  | { readonly kind: 'schedules' }
  // view: the board tab to show; without it the tab holding the key's row (Working when there is no key).
  | { readonly kind: 'board'; readonly key: string | null; readonly view?: 'available' }
  | { readonly kind: 'workspace'; readonly tab: string; readonly session: string }
  | { readonly kind: 'url'; readonly url: string }
  | { readonly kind: 'teams'; readonly key: string; readonly conversationId: string }
  | { readonly kind: 'timesheet' }
  | { readonly kind: 'ticketUpdate'; readonly key: string } // opens the old / new comparison
  | { readonly kind: 'autopilot' } // opens the agent's requests and log

export interface Notice {
  readonly id: number
  readonly at: string // ISO instant
  readonly topic: NoticeTopic
  readonly tone: NoticeTone
  readonly event: NoticeEvent
  readonly target: NoticeTarget | null
  readonly place: string | null // what the notice is about; opening that place reads it
  readonly read: boolean
}

export interface NoticeChannels {
  readonly toast: boolean
  readonly desktop: boolean
  readonly phone: boolean
}

export type NoticePrefs = Readonly<Partial<Record<NoticeTopic, Partial<NoticeChannels>>>>

export const NOTICE_CAP = 100
const READ_LIFETIME_MS = 24 * 60 * 60 * 1000
const UNREAD_LIFETIME_MS = 7 * READ_LIFETIME_MS

// Toast always; desktop for what waits on the user, phone for the PR and Jira news.
const DEFAULT_CHANNELS: Readonly<Record<NoticeTopic, NoticeChannels>> = {
  claude: { toast: true, desktop: true, phone: false },
  pr: { toast: true, desktop: false, phone: true },
  jira: { toast: true, desktop: false, phone: true },
  teams: { toast: true, desktop: true, phone: false },
  teamsMention: { toast: true, desktop: true, phone: true },
  suggestions: { toast: true, desktop: false, phone: false },
  knowledge: { toast: true, desktop: true, phone: false },
  // The phone gets the run's own push already.
  log: { toast: true, desktop: true, phone: false },
  other: { toast: true, desktop: true, phone: false },
}

// A Claude session keeps one notice: each turn's replaces the last, in the bell and (by its tag) on the phone.
function replacesSamePlace(notice: Notice): boolean {
  return notice.event.type === 'claudeWait' && notice.place !== null
}

export function addNotice(notices: readonly Notice[], notice: Notice): readonly Notice[] {
  const kept = replacesSamePlace(notice)
    ? notices.filter((old) => !(old.event.type === 'claudeWait' && old.place === notice.place))
    : notices
  return [...kept, notice].slice(-NOTICE_CAP)
}

// A push with the same tag replaces the earlier one on the device.
export function noticeTag(notice: Notice): string {
  return replacesSamePlace(notice) && notice.place !== null
    ? `notice-${notice.place}`
    : `notice-${String(notice.id)}`
}

// Counted from when the notice came: a read one goes after a day, an unread one after a week. The same list when none expired.
export function removeExpired(notices: readonly Notice[], now: string): readonly Notice[] {
  const nowMs = Date.parse(now)
  const kept = notices.filter(
    (notice) =>
      nowMs - Date.parse(notice.at) <= (notice.read ? READ_LIFETIME_MS : UNREAD_LIFETIME_MS),
  )
  return kept.length === notices.length ? notices : kept
}

// An id no longer kept changes nothing.
export function markRead(notices: readonly Notice[], id: number): readonly Notice[] {
  if (!notices.some((notice) => notice.id === id && !notice.read)) {
    return notices
  }
  return notices.map((notice) => (notice.id === id ? { ...notice, read: true } : notice))
}

// The same list when no unread notice is about that place.
export function markReadAt(notices: readonly Notice[], place: string): readonly Notice[] {
  if (!notices.some((notice) => !notice.read && notice.place === place)) {
    return notices
  }
  return notices.map((notice) =>
    !notice.read && notice.place === place ? { ...notice, read: true } : notice,
  )
}

export function markAllRead(notices: readonly Notice[]): readonly Notice[] {
  if (notices.every((notice) => notice.read)) {
    return notices
  }
  return notices.map((notice) => (notice.read ? notice : { ...notice, read: true }))
}

// A saved choice overrides one channel; the rest keep the topic's default.
export function noticeChannels(topic: NoticeTopic, prefs: NoticePrefs): NoticeChannels {
  return { ...DEFAULT_CHANNELS[topic], ...prefs[topic] }
}

type Say = (key: CoreTextKey, params?: TextParams) => string

const WAIT_KEYS: Readonly<Record<WaitReason, CoreTextKey>> = {
  finished: 'notices.claudeFinished',
  permission: 'notices.claudePermission',
  question: 'notices.claudeQuestion',
}

const MAX_REQUEST_LENGTH = 150
const MAX_REQUEST_LINES = 3

// Only a command the notice shows whole may be allowed from it: a cut one could hide what it does.
export function fitsNotice({ detail }: WaitRequest): boolean {
  return (
    detail === null ||
    (detail.length <= MAX_REQUEST_LENGTH && detail.split('\n').length <= MAX_REQUEST_LINES)
  )
}

function waitSentence(wait: WaitReason, request: WaitRequest | undefined, say: Say): string {
  if (wait !== 'permission' || request === undefined) {
    return say(WAIT_KEYS[wait])
  }
  const { toolName: tool, detail } = request
  if (detail === null) {
    return say('notices.claudePermissionTool', { tool })
  }
  const cut = detail.split('\n').slice(0, MAX_REQUEST_LINES).join('\n').slice(0, MAX_REQUEST_LENGTH)
  return say('notices.claudePermissionFor', {
    tool,
    detail: fitsNotice(request) ? detail : `${cut}...`,
  })
}

const VOTE_KEYS: Readonly<Partial<Record<PrVote, CoreTextKey>>> = {
  approved: 'notices.prApproved',
  waitingForAuthor: 'notices.prWaitingForAuthor',
  rejected: 'notices.prRejected',
}

const FIELD_KEYS: Readonly<Record<TicketField, CoreTextKey>> = {
  summary: 'notices.fieldSummary',
  description: 'notices.fieldDescription',
  attachments: 'notices.fieldAttachments',
  dueDate: 'notices.fieldDueDate',
  eta: 'notices.fieldEta',
  devPriority: 'notices.fieldDevPriority',
}

const ISSUE_KEYS: Readonly<Record<WeekReviewItem['issue'], CoreTextKey>> = {
  notFound: 'notices.weekReviewNotFound',
  notMine: 'notices.weekReviewNotMine',
  tscOnly: 'notices.weekReviewTscOnly',
  hrmOnly: 'notices.weekReviewHrmOnly',
}

const SCAN_KEYS: Readonly<Partial<Record<ScanOutcome, CoreTextKey>>> = {
  stopped: 'notices.scanStopped',
  failed: 'notices.scanFailed',
}

function prText(event: NoticeEvent, say: Say): string | null {
  switch (event.type) {
    case 'prMerged':
      return say('notices.prMerged', { key: event.key, branch: event.branch })
    case 'prBuildFailed':
      return say('notices.prBuildFailed', { key: event.key, branch: event.branch })
    case 'prConflicted':
      return say('notices.prConflicted', { key: event.key, branch: event.branch })
    case 'prComments':
      return say('notices.prComments', { key: event.key, branch: event.branch, count: event.count })
    case 'prVote':
      return say(VOTE_KEYS[event.vote] ?? 'notices.prNewVote', {
        key: event.key,
        branch: event.branch,
      })
    case 'prReviewRequested':
      return say('notices.prReviewRequested', { author: event.author, title: event.title })
    case 'prBehind':
      return say('notices.prBehind', {
        key: event.key,
        list: event.prs
          .map(({ branch, behind }) => say('notices.prBehindItem', { branch, count: behind }))
          .join(', '),
      })
    default:
      return null
  }
}

function deployText(event: NoticeEvent, say: Say): string | null {
  switch (event.type) {
    case 'devMerged':
      return say('notices.devMerged', { key: event.key })
    case 'deployed':
      return say(event.moved ? 'notices.deployedMoved' : 'notices.deployedAsk', { key: event.key })
    case 'deployFailed':
      return say('notices.deployFailed', { key: event.key, pipeline: event.pipeline })
    default:
      return null
  }
}

// "MDP-12 (Mon): not yours, did you mean MDP-21?" (port of WeekReview.ItemText).
function weekReviewItemText(item: WeekReviewItem, say: Say): string {
  const weekday = new Date(`${item.date}T00:00:00Z`).getUTCDay()
  const day = say('notices.weekdays').split(',')[weekday] ?? item.date
  const suggestion =
    item.suggestedKey === null
      ? ''
      : say('notices.weekReviewSuggestion', { key: item.suggestedKey })
  return say('notices.weekReviewItem', {
    key: item.ticketKey,
    day,
    issue: say(ISSUE_KEYS[item.issue]),
    suggestion,
  })
}

// One notice for the week; the HRM hint only when HRM holds a wrong ticket, since its MCP has no edit or delete.
function weekReviewText(items: readonly WeekReviewItem[], say: Say): string {
  const list = items.map((item) => weekReviewItemText(item, say)).join('; ')
  const isHrmWrong = items.some((item) => item.issue !== 'tscOnly')
  return say(isHrmWrong ? 'notices.weekReviewFixHrm' : 'notices.weekReview', {
    count: items.length,
    list,
  })
}

function logRunText(logged: number, kept: number, timedOut: boolean, say: Say): string {
  if (timedOut) {
    return say('notices.logTimedOut', { kept })
  }
  return kept === 0 ? say('notices.logDone', { logged }) : say('notices.logKept', { logged, kept })
}

function jiraPollText(event: NoticeEvent, say: Say): string | null {
  switch (event.type) {
    case 'newTickets':
      return say('notices.newTickets', { keys: event.keys.join(', ') })
    case 'qcBugLogged':
      return say('notices.qcBugLogged', {
        key: event.key,
        parentKey: event.parentKey,
        summary: event.summary,
      })
    case 'ticketsDone':
      return say('notices.ticketsDone', { keys: event.keys.join(', ') })
    case 'ticketsReopened':
      return say('notices.ticketsReopened', { keys: event.keys.join(', ') })
    case 'ticketReturned':
      return say('notices.ticketReturned', { key: event.key, status: event.status })
    case 'worktreesCleaned':
      return say('notices.worktreesCleaned', { keys: event.keys.join(', ') })
    case 'autoStartFailed':
      return say('notices.autoStartFailed', { key: event.key, code: event.code })
    default:
      return null
  }
}

function ticketText(event: NoticeEvent, say: Say): string | null {
  switch (event.type) {
    case 'movedToReadyToTest':
      return say('notices.movedToReadyToTest', { key: event.key })
    case 'alreadyPastReadyToTest':
      return say('notices.alreadyPastReadyToTest', { key: event.key })
    case 'ticketMissing':
      return say('notices.ticketMissing', { key: event.key })
    case 'transitionFailed':
      return say('notices.transitionFailed', { key: event.key, status: event.status })
    case 'ticketUpdated': {
      const fields = event.fields.map((field) => say(FIELD_KEYS[field])).join(', ')
      return event.changedBy === null
        ? say('notices.ticketUpdated', { key: event.key, fields })
        : say('notices.ticketUpdatedBy', { key: event.key, fields, changedBy: event.changedBy })
    }
    default:
      return null
  }
}

// One sentence per event, the same meaning as the C# app's notices; branch is a label like "FE Portal dev".
// The text of each language lives in i18n/en.ts and vi.ts.
type TeamsNotice = Extract<NoticeEvent, { readonly type: 'teamsMessage' }>

// "Minh (Tech Leader) wrote in MDP-1": the role after a Teams name adds nothing here.
function teamsHeadline(event: TeamsNotice, say: Say): string {
  return say(event.mention ? 'notices.teamsMention' : 'notices.teamsMessage', {
    sender: event.sender.replace(/\s*\([^()]*\)$/, ''),
    key: event.key,
  })
}

// The conversation's title often starts with the ticket key, which the headline has already.
function teamsTitle(event: TeamsNotice): string {
  const title = event.title.trim()
  return title.startsWith(event.key) ? title.slice(event.key.length).replace(/^[\s:-]+/, '') : title
}

// A notice for a list, where a long title gets a line of its own.
export function noticeLines(
  event: NoticeEvent,
  language: 'en' | 'vi',
): { readonly headline: string; readonly detail: string | null } {
  if (event.type !== 'teamsMessage') {
    return { headline: noticeText(event, language), detail: null }
  }
  const title = teamsTitle(event)
  return {
    headline: teamsHeadline(event, (key, params) => coreText(language, key, params)),
    detail: title === '' ? null : title,
  }
}

export function noticeText(event: NoticeEvent, language: 'en' | 'vi'): string {
  const say: Say = (key, params) => coreText(language, key, params)
  const known =
    prText(event, say) ??
    deployText(event, say) ??
    jiraPollText(event, say) ??
    ticketText(event, say)
  if (known !== null) {
    return known
  }
  switch (event.type) {
    case 'claudeWait':
      return say('notices.claudeWait', {
        subject: event.subject,
        sentence: waitSentence(event.wait, event.request, say),
      })
    case 'scanBad':
      return say(SCAN_KEYS[event.outcome] ?? 'notices.scanProblems')
    case 'suggestionsUrgent':
      return say('notices.suggestionsUrgent', { keys: event.keys.join(', ') })
    case 'teamsMessage': {
      const title = teamsTitle(event)
      return `${teamsHeadline(event, say)}${title === '' ? '' : ` (${title})`}.`
    }
    case 'qcBugFixed':
      return say('notices.qcBugFixed', { key: event.key, parentKey: event.parentKey })
    case 'dbReviewApproved':
      return say('notices.dbReviewApproved', { key: event.key, approver: event.approver })
    case 'logRun':
      return logRunText(event.logged, event.kept, event.timedOut, say)
    case 'weekReview':
      return weekReviewText(event.items, say)
    case 'logReminder':
      return say('notices.logReminder')
    case 'devTunnelSignIn':
      return say('notices.devTunnelSignIn', { url: event.url, code: event.code })
    case 'autopilotRan':
      return say('notices.autopilotRan', {
        key: event.key,
        action: say(`autopilotActions.${event.action}`),
      })
    case 'autopilotRanMany':
      return say('notices.autopilotRanMany', {
        count: event.keys.length,
        keys: event.keys.join(', '),
      })
    case 'autopilotAskedMany':
      return say('notices.autopilotAskedMany', {
        count: event.keys.length,
        keys: event.keys.join(', '),
      })
    case 'autopilotFailed':
      return say('notices.autopilotFailed', {
        key: event.key,
        action: say(`autopilotActions.${event.action}`),
      })
    case 'autopilotAsked':
      return say('notices.autopilotAsked', {
        key: event.key,
        action: say(`autopilotActions.${event.action}`),
      })
    default:
      return ''
  }
}

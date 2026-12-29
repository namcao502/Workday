import {
  addNotice,
  coreText,
  fitsNotice,
  isAtPc,
  markAllRead,
  markRead,
  markReadAt,
  noticeChannels,
  noticeTag,
  noticeText,
  NOTICE_CAP,
  removeExpired,
  type Notice,
  type DesktopPresence,
  type NoticeEvent,
  type NoticePrefs,
  type NoticeRouting,
  type NoticesView,
  type NoticeTarget,
  type NoticeTone,
  type NoticeTopic,
} from '@workmate/core'
import type { EventSink } from '../events.js'
import type { PushAction, PushMessage } from '../remote/pushService.js'

export interface NoticeInput {
  readonly topic: NoticeTopic
  readonly tone: NoticeTone
  readonly event: NoticeEvent
  readonly target: NoticeTarget | null
  readonly place: string | null // "session:<name>", "pr-comments:<KEY>", "board"
}

export interface NoticeServiceDeps {
  readonly initial: readonly Notice[]
  readonly save: (notices: readonly Notice[]) => Promise<void>
  readonly events: EventSink
  readonly now: () => Date
  readonly push: (message: PushMessage) => Promise<void>
  readonly pushLocal: (message: PushMessage) => Promise<void> // this PC's browser, window closed
  readonly settings: () => {
    readonly prefs: NoticePrefs
    readonly language: 'en' | 'vi'
    readonly routing: NoticeRouting
  }
  readonly logError: (message: string, error: unknown) => void
}

const MINUTE_MS = 60_000
// The tickets page opens the agent's requests over itself, on the PC and on a phone.
const AUTOPILOT_URL = '/#/tickets?agent=1'

// What a phone has no page for opens the board there.
function pushUrl(target: NoticeTarget | null): string {
  if (target?.kind === 'ticketUpdate') {
    return ticketUpdateUrl(target.key)
  }
  if (target?.kind === 'board') {
    return boardUrl(target)
  }
  if (target?.kind === 'autopilot') {
    return AUTOPILOT_URL
  }
  if (target?.kind === 'workspace') {
    return workspaceUrl(target)
  }
  return target !== null && target.kind === 'url' ? target.url : boardUrl(null)
}

function workspaceUrl(target: Extract<NoticeTarget, { kind: 'workspace' }>): string {
  return `/#/workspace/${encodeURIComponent(target.tab)}/${encodeURIComponent(target.session)}`
}

// The tickets page opens the tab in the query: Available, or the one holding the key's row.
function boardUrl(target: Extract<NoticeTarget, { kind: 'board' }> | null): string {
  if (target?.view !== undefined) {
    return `/#/tickets?view=${target.view}`
  }
  return target === null || target.key === null
    ? '/#/tickets'
    : `/#/tickets?key=${encodeURIComponent(target.key)}`
}

// The tickets page opens the old / new comparison of the key in the query.
function ticketUpdateUrl(key: string): string {
  return `/#/tickets?update=${encodeURIComponent(key)}`
}

// Local push opens the PC's own page, so a workspace or Teams notice keeps its full target.
function localUrl(target: NoticeTarget | null): string {
  if (target === null) {
    return '/'
  }
  switch (target.kind) {
    case 'url':
      return target.url
    case 'schedules':
      return '/#/schedules'
    case 'timesheet':
      return '/#/timesheet'
    case 'board':
      return boardUrl(target)
    case 'ticketUpdate':
      return ticketUpdateUrl(target.key)
    case 'workspace':
      return workspaceUrl(target)
    case 'teams':
      return `/#/workspace/${encodeURIComponent(target.key)}?teams=${encodeURIComponent(target.conversationId)}`
    case 'autopilot':
      return AUTOPILOT_URL
  }
}

const ASKED_PLACE = /^autopilot:(\d+)$/

// This once only, never "always", and only for a request the text shows whole.
function permissionActions(
  { event, target }: Notice,
  language: 'en' | 'vi',
): readonly PushAction[] | null {
  if (
    event.type !== 'claudeWait' ||
    event.request === undefined ||
    target?.kind !== 'workspace' ||
    !fitsNotice(event.request)
  ) {
    return null
  }
  const path = `/api/workspace/sessions/${encodeURIComponent(target.session)}/requests/${encodeURIComponent(event.request.id)}`
  return [
    {
      action: 'allow',
      title: coreText(language, 'push.allow'),
      path,
      body: { kind: 'allow', always: false },
    },
    {
      action: 'deny',
      title: coreText(language, 'push.deny'),
      path,
      body: { kind: 'deny', message: '' },
    },
  ]
}

// An agent's question gets Approve and Skip on the notification itself, a permission Allow once and Deny.
function pushActions(
  notice: Notice,
  language: 'en' | 'vi',
): { readonly actions?: readonly PushAction[] } {
  const permission = permissionActions(notice, language)
  if (permission !== null) {
    return { actions: permission }
  }
  const id =
    notice.event.type === 'autopilotAsked' ? ASKED_PLACE.exec(notice.place ?? '')?.[1] : undefined
  if (id === undefined) {
    return {}
  }
  const path = (choice: string): string => `/api/autopilot/requests/${id}/${choice}`
  return {
    actions: [
      { action: 'approve', title: coreText(language, 'push.approve'), path: path('approve') },
      { action: 'skip', title: coreText(language, 'push.skip'), path: path('skip') },
    ],
  }
}

export class NoticeService {
  private notices: readonly Notice[]
  private nextId: number
  private queue: Promise<unknown> = Promise.resolve()
  private presence: DesktopPresence | null = null

  constructor(private readonly deps: NoticeServiceDeps) {
    // Whatever came back from a restart counts as seen.
    const kept = removeExpired(deps.initial, deps.now().toISOString())
    this.notices = markAllRead(kept).slice(-NOTICE_CAP)
    this.nextId = this.notices.reduce((max, notice) => Math.max(max, notice.id), 0) + 1
  }

  view(): NoticesView {
    const notices = removeExpired(this.notices, this.deps.now().toISOString())
    const { prefs } = this.deps.settings()
    return { notices, unread: notices.filter((notice) => !notice.read).length, prefs }
  }

  // Never fails: a failed save is logged and the notice stays in memory.
  async add(input: NoticeInput): Promise<Notice> {
    const notice = await this.enqueue(async () => {
      const now = this.deps.now().toISOString()
      const added: Notice = { ...input, id: this.nextId, at: now, read: false }
      this.nextId += 1
      await this.commit(addNotice(removeExpired(this.notices, now), added))
      return added
    })
    this.pushToPhone(notice)
    this.pushToDesktop(notice)
    return notice
  }

  // The desktop app's report of Windows input and lock state.
  reportPresence(idleSeconds: number, locked: boolean): void {
    this.presence = { idleSeconds, locked, at: this.deps.now().toISOString() }
  }

  // True while the phone should wait: the user is at the PC and asked for Teams-style routing.
  holdsPhone(): boolean {
    const { routing } = this.deps.settings()
    return (
      routing.phoneOnlyWhenAway && isAtPc(this.presence, routing, this.deps.now().toISOString())
    )
  }

  markRead(id: number): Promise<void> {
    return this.enqueue(() => this.commit(markRead(this.notices, id)))
  }

  markReadAt(place: string): Promise<void> {
    return this.enqueue(() => this.commit(markReadAt(this.notices, place)))
  }

  markAllRead(): Promise<void> {
    return this.enqueue(() => this.commit(markAllRead(this.notices)))
  }

  private pushToPhone(notice: Notice): void {
    const { prefs, language, routing } = this.deps.settings()
    if (!noticeChannels(notice.topic, prefs).phone) {
      return
    }
    const message: PushMessage = {
      title: 'Workmate',
      body: noticeText(notice.event, language),
      url: pushUrl(notice.target),
      tag: noticeTag(notice),
      ...pushActions(notice, language),
    }
    if (!this.holdsPhone()) {
      this.sendToPhone(message)
      return
    }
    if (routing.fallbackMinutes === 0) {
      return
    }
    // Like Teams: what is still unread by then reaches the phone, but only once the user has left the PC.
    this.sendWhenAway(notice.id, message, routing.fallbackMinutes * MINUTE_MS)
  }

  // Checks again every minute while the user stays at the PC; a notice read or expired meanwhile is dropped.
  private sendWhenAway(id: number, message: PushMessage, delay: number): void {
    const timer = setTimeout(() => {
      const current = this.notices.find((candidate) => candidate.id === id)
      const now = this.deps.now().toISOString()
      if (current === undefined || current.read || removeExpired([current], now).length === 0) {
        return
      }
      if (this.holdsPhone()) {
        this.sendWhenAway(id, message, MINUTE_MS)
        return
      }
      this.sendToPhone(message)
    }, delay)
    timer.unref()
  }

  private sendToPhone(message: PushMessage): void {
    this.deps.push(message).catch((error: unknown) => {
      this.deps.logError('Pushing a notice failed', error)
    })
  }

  private pushToDesktop(notice: Notice): void {
    const { prefs, language } = this.deps.settings()
    if (!noticeChannels(notice.topic, prefs).desktop) {
      return
    }
    const message: PushMessage = {
      title: 'Workmate',
      body: noticeText(notice.event, language),
      url: localUrl(notice.target),
      tag: noticeTag(notice),
      ...pushActions(notice, language),
    }
    this.deps.pushLocal(message).catch((error: unknown) => {
      this.deps.logError('Pushing a notice locally failed', error)
    })
  }

  private enqueue<Result>(work: () => Promise<Result>): Promise<Result> {
    const run = this.queue.then(work)
    this.queue = run.catch(() => undefined)
    return run
  }

  // The bell never breaks its caller: a failed save is logged and memory still changes.
  private async commit(next: readonly Notice[]): Promise<void> {
    if (next === this.notices) {
      return
    }
    try {
      await this.deps.save(next)
    } catch (error: unknown) {
      this.deps.logError('Saving the notices failed', error)
    }
    this.notices = next
    this.deps.events.broadcast({ type: 'notices.changed' })
  }
}

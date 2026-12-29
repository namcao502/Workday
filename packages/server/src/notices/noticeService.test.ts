import type { Notice, NoticePrefs, NoticeRouting, ServerEvent } from '@workmate/core'
import { DEFAULT_NOTICE_ROUTING, NOTICE_CAP } from '@workmate/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PushMessage } from '../remote/pushService.js'
import { NoticeService, type NoticeInput } from './noticeService.js'

const NOW = new Date('2026-11-13T10:00:00Z')
const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS

interface Harness {
  readonly service: NoticeService
  readonly saved: (readonly Notice[])[]
  readonly events: ServerEvent[]
  readonly pushes: { message: PushMessage }[]
  readonly localPushes: PushMessage[]
  readonly errors: string[]
}

function input(overrides: Partial<NoticeInput> = {}): NoticeInput {
  return {
    topic: 'other',
    tone: 'info',
    event: { type: 'ticketMissing', key: 'MDP-1' },
    target: null,
    place: null,
    ...overrides,
  }
}

function aged(id: number, ageMs: number, read: boolean): Notice {
  return { ...input(), id, at: new Date(NOW.getTime() - ageMs).toISOString(), read }
}

function harness(
  options: {
    initial?: readonly Notice[]
    prefs?: NoticePrefs
    routing?: NoticeRouting
    failSave?: boolean
    failLocalPush?: boolean
    now?: () => Date
  } = {},
): Harness {
  const saved: (readonly Notice[])[] = []
  const events: ServerEvent[] = []
  const pushes: { message: PushMessage }[] = []
  const localPushes: PushMessage[] = []
  const errors: string[] = []
  const service = new NoticeService({
    initial: options.initial ?? [],
    save: (notices) => {
      if (options.failSave === true) {
        return Promise.reject(new Error('disk full'))
      }
      saved.push(notices)
      return Promise.resolve()
    },
    events: { broadcast: (event) => events.push(event) },
    now: options.now ?? (() => NOW),
    push: (message) => {
      pushes.push({ message })
      return Promise.resolve()
    },
    pushLocal: (message) => {
      if (options.failLocalPush === true) {
        return Promise.reject(new Error('boom'))
      }
      localPushes.push(message)
      return Promise.resolve()
    },
    settings: () => ({
      prefs: options.prefs ?? {},
      language: 'en',
      routing: options.routing ?? DEFAULT_NOTICE_ROUTING,
    }),
    logError: (message) => errors.push(message),
  })
  return { service, saved, events, pushes, localPushes, errors }
}

describe('NoticeService', () => {
  it('add keeps the notice unread, saves, broadcasts and counts it', async () => {
    const { service, saved, events } = harness()

    const notice = await service.add(input({ topic: 'claude', place: 'session:MDP-1' }))

    expect(notice).toMatchObject({ id: 1, read: false, topic: 'claude', at: NOW.toISOString() })
    expect(service.view().unread).toBe(1)
    expect(saved).toHaveLength(1)
    expect(events).toEqual([{ type: 'notices.changed' }])
  })

  it('a restart reads the saved notices as read and the ids go on', async () => {
    const { service } = harness({ initial: [aged(7, HOUR_MS, false)] })

    const next = await service.add(input())

    expect(service.view().notices[0]).toMatchObject({ id: 7, read: true })
    expect(next.id).toBe(8)
  })

  it('a restart drops expired notices before marking the rest read', () => {
    const { service } = harness({
      initial: [
        aged(1, 2 * DAY_MS, true),
        aged(2, 12 * HOUR_MS, false),
        aged(3, 8 * DAY_MS, false),
      ],
    })

    expect(service.view().notices.map((notice) => notice.id)).toEqual([2])
  })

  it('add keeps the newest hundred', async () => {
    const { service } = harness()

    for (let index = 1; index <= NOTICE_CAP + 5; index += 1) {
      await service.add(input())
    }

    const { notices } = service.view()
    expect(notices).toHaveLength(NOTICE_CAP)
    expect(notices[0]?.id).toBe(6)
  })

  it('add and view drop what expired; add saves the shorter list', async () => {
    let now = NOW
    const { service, saved } = harness({ now: () => now })
    await service.add(input())
    await service.markAllRead()
    now = new Date(NOW.getTime() + 2 * DAY_MS)

    expect(service.view().notices).toEqual([])
    await service.add(input())

    expect(saved[saved.length - 1]?.map((notice) => notice.id)).toEqual([2])
  })

  it('markRead, markReadAt and markAllRead save and broadcast only on a change', async () => {
    const { service, saved, events } = harness()
    const one = await service.add(input({ place: 'session:MDP-1' }))
    await service.add(input({ place: 'session:MDP-2' }))
    await service.add(input({ place: 'session:MDP-1' }))
    events.length = 0
    saved.length = 0

    await service.markRead(one.id)
    await service.markRead(one.id)
    await service.markReadAt('session:MDP-1')
    await service.markReadAt('session:MDP-1')

    expect(service.view().unread).toBe(1)
    await service.markAllRead()
    await service.markAllRead()
    expect(service.view().unread).toBe(0)
    expect(saved).toHaveLength(3)
    expect(events).toHaveLength(3)
  })

  it("add pushes to the devices only when the topic's phone channel is on", async () => {
    const { service, pushes } = harness({ prefs: { jira: { phone: true }, pr: { phone: false } } })

    await service.add(input({ topic: 'jira' }))
    await service.add(input({ topic: 'pr' }))
    await service.add(input({ topic: 'claude' }))
    await service.add(
      input({ topic: 'jira', target: { kind: 'url', url: 'https://example.com/pr/1' } }),
    )

    expect(pushes).toHaveLength(2)
    expect(pushes[0]?.message).toEqual({
      title: 'Workmate',
      body: 'MDP-1 was not found in Jira.',
      url: '/#/tickets',
      tag: 'notice-1',
    })
    expect(pushes[1]?.message.url).toBe('https://example.com/pr/1')
  })

  it('a board notice opens its tab: Available, or the one holding the ticket', async () => {
    const { service, pushes } = harness({
      prefs: { suggestions: { phone: true }, jira: { phone: true } },
    })

    await service.add(
      input({ topic: 'suggestions', target: { kind: 'board', key: null, view: 'available' } }),
    )
    await service.add(input({ topic: 'jira', target: { kind: 'board', key: 'MDP-7' } }))

    expect(pushes.map((push) => push.message.url)).toEqual([
      '/#/tickets?view=available',
      '/#/tickets?key=MDP-7',
    ])
  })

  it('a Claude notice is pushed under its session tag, so the next one replaces it on the phone', async () => {
    const { service, pushes, localPushes } = harness({
      prefs: { claude: { desktop: true, phone: true } },
    })
    const claude = input({
      topic: 'claude',
      event: { type: 'claudeWait', subject: 'MDP-1', wait: 'finished' },
      target: { kind: 'workspace', tab: 'MDP-1', session: 'MDP-1~1' },
      place: 'session:MDP-1~1',
    })

    await service.add(claude)
    await service.add(claude)

    expect(pushes.map((push) => push.message.tag)).toEqual([
      'notice-session:MDP-1~1',
      'notice-session:MDP-1~1',
    ])
    expect(localPushes.map((push) => push.tag)).toEqual([
      'notice-session:MDP-1~1',
      'notice-session:MDP-1~1',
    ])
    expect(service.view().notices).toHaveLength(1)
  })

  it("an agent's question carries Approve and Skip buttons to the phone and the PC", async () => {
    const { service, pushes, localPushes } = harness({
      prefs: { pr: { desktop: true, phone: true } },
    })

    await service.add(
      input({
        topic: 'pr',
        event: { type: 'autopilotAsked', key: 'MDP-1', action: 'pushBranch' },
        target: { kind: 'autopilot' },
        place: 'autopilot:7',
      }),
    )

    const actions = [
      { action: 'approve', title: 'Approve', path: '/api/autopilot/requests/7/approve' },
      { action: 'skip', title: 'Skip', path: '/api/autopilot/requests/7/skip' },
    ]
    expect(pushes[0]?.message.actions).toEqual(actions)
    expect(localPushes[0]?.actions).toEqual(actions)
  })

  it('a permission carries Allow once and Deny, only while its command shows whole', async () => {
    const { service, pushes } = harness({ prefs: { claude: { phone: true } } })
    const ask = (detail: string): Promise<unknown> =>
      service.add(
        input({
          topic: 'claude',
          event: {
            type: 'claudeWait',
            subject: 'MDP-1',
            wait: 'permission',
            request: { id: 'toolu 1', toolName: 'Bash', detail },
          },
          target: { kind: 'workspace', tab: 'MDP-1', session: 'MDP-1~2' },
          place: 'session:MDP-1~2',
        }),
      )

    await ask('git push')
    await ask('x'.repeat(400))

    const path = '/api/workspace/sessions/MDP-1~2/requests/toolu%201'
    expect(pushes[0]?.message).toEqual({
      title: 'Workmate',
      body: 'MDP-1: Claude asks to use Bash: git push',
      url: '/#/workspace/MDP-1/MDP-1~2',
      tag: 'notice-session:MDP-1~2',
      actions: [
        { action: 'allow', title: 'Allow once', path, body: { kind: 'allow', always: false } },
        { action: 'deny', title: 'Deny', path, body: { kind: 'deny', message: '' } },
      ],
    })
    expect(pushes[1]?.message.actions).toBeUndefined()
  })

  it('an agent notice opens its requests on the PC and the phone', async () => {
    const { service, pushes, localPushes } = harness({
      prefs: { pr: { desktop: true, phone: true } },
    })

    await service.add(input({ topic: 'pr', target: { kind: 'autopilot' } }))

    expect(localPushes[0]?.url).toBe('/#/tickets?agent=1')
    expect(pushes[0]?.message.url).toBe('/#/tickets?agent=1')
  })

  it('a ticket-update notice links to its comparison on the PC and the phone', async () => {
    const { service, pushes, localPushes } = harness({
      prefs: { jira: { desktop: true, phone: true } },
    })

    await service.add(input({ topic: 'jira', target: { kind: 'ticketUpdate', key: 'MDP-1' } }))

    expect(localPushes[0]?.url).toBe('/#/tickets?update=MDP-1')
    expect(pushes[0]?.message.url).toBe('/#/tickets?update=MDP-1')
  })

  it('a failed save still returns the notice and broadcasts', async () => {
    const { service, events, errors } = harness({ failSave: true })

    const notice = await service.add(input())

    expect(notice.id).toBe(1)
    expect(service.view().notices).toHaveLength(1)
    expect(events).toEqual([{ type: 'notices.changed' }])
    expect(errors).toEqual(['Saving the notices failed'])
  })

  it('a desktop notice is pushed to local subscriptions with its tag', async () => {
    const { service, localPushes } = harness({ prefs: { other: { desktop: true } } })

    const notice = await service.add(
      input({ target: { kind: 'workspace', tab: 'MDP-1', session: 'MDP-1~2' } }),
    )

    expect(localPushes).toEqual([
      {
        title: 'Workmate',
        body: expect.stringContaining('MDP-1') as string,
        url: '/#/workspace/MDP-1/MDP-1~2',
        tag: `notice-${String(notice.id)}`,
      },
    ])
  })

  it('a notice without the desktop channel is not pushed locally', async () => {
    const { service, localPushes } = harness({ prefs: { other: { desktop: false } } })

    await service.add(input())

    expect(localPushes).toEqual([])
  })

  it('a failed local push is only logged', async () => {
    const { service, errors } = harness({
      prefs: { other: { desktop: true } },
      failLocalPush: true,
    })
    await service.add(input())
    await vi.waitFor(() => {
      expect(errors).toHaveLength(1)
    })

    expect(errors).toEqual(['Pushing a notice locally failed'])
  })
})

describe('NoticeService phone routing', () => {
  const phoneOn: NoticePrefs = { claude: { phone: true } }
  const MINUTE = 60_000

  afterEach(() => {
    vi.useRealTimers()
  })

  it('pushes to the phone at once when no desktop app reports presence', async () => {
    const { service, pushes } = harness({ prefs: phoneOn })
    await service.add(input({ topic: 'claude' }))
    expect(pushes).toHaveLength(1)
  })

  it('holds the phone while the user is at the PC, then sends it if still unread once they are away', async () => {
    vi.useFakeTimers()
    const { service, pushes } = harness({ prefs: phoneOn })
    service.reportPresence(10, false)
    await service.add(input({ topic: 'claude' }))
    expect(pushes).toHaveLength(0)
    service.reportPresence(600, false)
    await vi.advanceTimersByTimeAsync(5 * MINUTE)
    expect(pushes).toHaveLength(1)
  })

  it('an unread notice keeps waiting while the user is still at the PC, and goes once they leave', async () => {
    vi.useFakeTimers()
    const { service, pushes } = harness({ prefs: phoneOn })
    service.reportPresence(10, false)
    await service.add(input({ topic: 'claude' }))
    await vi.advanceTimersByTimeAsync(30 * MINUTE)
    expect(pushes).toHaveLength(0)
    service.reportPresence(10, true)
    await vi.advanceTimersByTimeAsync(MINUTE)
    expect(pushes).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(30 * MINUTE)
    expect(pushes).toHaveLength(1)
  })

  it('a waiting notice read on the PC is never sent', async () => {
    vi.useFakeTimers()
    const { service, pushes } = harness({ prefs: phoneOn })
    service.reportPresence(10, false)
    const notice = await service.add(input({ topic: 'claude' }))
    await vi.advanceTimersByTimeAsync(10 * MINUTE)
    await service.markRead(notice.id)
    service.reportPresence(10, true)
    await vi.advanceTimersByTimeAsync(10 * MINUTE)
    expect(pushes).toHaveLength(0)
  })

  it('drops the held push once the notice is read on the PC', async () => {
    vi.useFakeTimers()
    const { service, pushes } = harness({ prefs: phoneOn })
    service.reportPresence(10, false)
    const notice = await service.add(input({ topic: 'claude' }))
    await service.markRead(notice.id)
    await vi.advanceTimersByTimeAsync(5 * MINUTE)
    expect(pushes).toHaveLength(0)
  })

  it('pushes at once when the PC is locked or idle', async () => {
    const { service, pushes } = harness({ prefs: phoneOn })
    service.reportPresence(10, true)
    await service.add(input({ topic: 'claude' }))
    service.reportPresence(600, false)
    await service.add(input({ topic: 'claude' }))
    expect(pushes).toHaveLength(2)
  })

  it('keeps the old behaviour when routing is off, and no fallback with 0 minutes', async () => {
    vi.useFakeTimers()
    const off = harness({
      prefs: phoneOn,
      routing: { ...DEFAULT_NOTICE_ROUTING, phoneOnlyWhenAway: false },
    })
    off.service.reportPresence(10, false)
    await off.service.add(input({ topic: 'claude' }))
    expect(off.pushes).toHaveLength(1)

    const never = harness({
      prefs: phoneOn,
      routing: { ...DEFAULT_NOTICE_ROUTING, fallbackMinutes: 0 },
    })
    never.service.reportPresence(10, false)
    await never.service.add(input({ topic: 'claude' }))
    await vi.advanceTimersByTimeAsync(60 * MINUTE)
    expect(never.pushes).toHaveLength(0)
  })
})

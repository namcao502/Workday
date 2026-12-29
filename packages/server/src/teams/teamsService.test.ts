import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TeamsConversationView } from '@workmate/core'
import { describe, expect, it } from 'vitest'
import { ME, NOON, pageOf, teamsMessage, threadOf } from '../testing/fakeTeams.js'
import { EMPTY_TEAMS_STATE } from './teamsStore.js'
import { indexedOwnPost, serviceRig } from '../testing/teamsServiceRig.js'

function threadIn(view: TeamsConversationView): { conversationId: string; rootId: string } | null {
  return view.state === 'thread'
    ? { conversationId: view.conversationId, rootId: view.thread.rootId }
    : null
}

function post(
  id: string,
  subject: string,
  minutes = 0,
  senderId = ME,
): ReturnType<typeof teamsMessage> {
  return teamsMessage(id, { subject, minutes, senderId })
}

describe('TeamsService.read', () => {
  it('uses the indexed own post without reading a page', async () => {
    const { teams, service } = serviceRig(['c1'], indexedOwnPost('c1', 'r1'))
    teams.threads.set('c1|r1', threadOf('c1', 'r1'))

    const view = await service.read('MDP-1', '')

    expect(threadIn(view)).toEqual({ conversationId: 'c1', rootId: 'r1' })
    expect(teams.pageCalls).toEqual([])
  })

  it('drops an indexed post that is gone and reports notPosted', async () => {
    const { teams, service, saved } = serviceRig(['c1'], indexedOwnPost('c1', 'r1'))
    // A deleted root still answers with its replies; the root itself is gone.
    teams.threads.set('c1|r1', { ...threadOf('c1', 'r1'), messages: [teamsMessage('x')] })

    const view = await service.read('MDP-1', '')

    expect(view.state).toBe('notPosted')
    expect(saved.index['c1']?.posts).toEqual({})
  })

  it('prefers an own post across channels, then the post channel', async () => {
    const { teams, service } = serviceRig(['c1', 'c2', 'c3'])
    teams.pages.set(
      'c1|',
      pageOf(
        null,
        post('someone-1', 'MDP-1 x', 50, 'someone'),
        post('someone-2', 'MDP-2 x', 1, 'someone'),
      ),
    )
    teams.pages.set('c2|', pageOf(null, post('mine-1', 'MDP-1 mine')))
    teams.pages.set('c3|', pageOf(null, post('someone-newer-2', 'MDP-2 y', 40, 'someone')))
    for (const [channelId, rootId] of [
      ['c1', 'someone-1'],
      ['c1', 'someone-2'],
      ['c2', 'mine-1'],
      ['c3', 'someone-newer-2'],
    ] as const) {
      teams.threads.set(`${channelId}|${rootId}`, threadOf(channelId, rootId))
    }

    const own = await service.read('MDP-1', '')
    const selected = await service.read('MDP-2', '')

    expect(threadIn(own)).toEqual({ conversationId: 'c2', rootId: 'mine-1' })
    expect(threadIn(selected)).toEqual({ conversationId: 'c1', rootId: 'someone-2' })
  })

  it('read returns searching while the deep scan is unfinished', async () => {
    const { teams, service, clock } = serviceRig(['c1'])
    teams.pages.set('c1|', pageOf('link1', post('a', 'MDP-5 x')))
    for (let page = 1; page < 20; page++) {
      teams.pages.set(
        `c1|link${String(page)}`,
        pageOf(`link${String(page + 1)}`, post(`m${String(page)}`, 'MDP-5 x')),
      )
    }

    const first = await service.read('MDP-1', '')
    clock.now = new Date(NOON.getTime() + 5_000)
    const second = await service.read('MDP-1', '')

    expect(first.state).toBe('searching')
    expect(second.state).toBe('notPosted')
  })

  it('a picked channel waits only for its own scan', async () => {
    const { teams, service } = serviceRig(['c1', 'c2'])
    teams.pages.set('c1|', pageOf('link1', post('a', 'MDP-5 x')))
    for (let page = 1; page < 30; page++) {
      teams.pages.set(
        `c1|link${String(page)}`,
        pageOf(`link${String(page + 1)}`, post(`m${String(page)}`, 'MDP-5 x')),
      )
    }

    const picked = await service.read('MDP-1', 'c2')

    expect(picked.state === 'notPosted' && picked.channelId).toBe('c2')
  })

  it('gives a draft for the first channel when the scan finds no post', async () => {
    const { service } = serviceRig(['c1', 'c2'])

    const view = await service.read('MDP-1', '')

    expect(view.state === 'notPosted' && view.channelId).toBe('c1')
    expect(view.state === 'notPosted' && view.draft.subject).toBe('MDP-1 Summary of MDP-1')
    expect(view.state === 'notPosted' && view.posted).toBe(false)
  })

  it('draft() rebuilds the draft without scanning any channel', async () => {
    const { teams, service } = serviceRig(['c1', 'c2'])

    const draft = await service.draft('MDP-1')

    expect(draft.subject).toBe('MDP-1 Summary of MDP-1')
    expect(teams.pageCalls).toHaveLength(0)
  })

  describe('the Database Review channel', () => {
    const LEAD = {
      mri: '8:orgid:00000000-0000-0000-0000-00000000000a',
      displayName: 'Minh Dinh (Lead)',
    }

    // Watches c1 (posts) and c2 (Database Review); the dev repo holds MDP-1's db-review.md and teams-post.md.
    function dbReviewRig(): ReturnType<typeof serviceRig> {
      const rig = serviceRig(['c1', 'c2'], {}, { ...EMPTY_TEAMS_STATE, people: [LEAD] })
      const repo = mkdtempSync(join(tmpdir(), 'teams-db-review-'))
      mkdirSync(join(repo, 'docs', 'MDP-1', 'plan'), { recursive: true })
      mkdirSync(join(repo, 'docs', 'MDP-1', 'ship'), { recursive: true })
      writeFileSync(
        join(repo, 'docs', 'MDP-1', 'plan', 'db-review.md'),
        'MDP-1: Add a column\n\ne thêm cột **IsNike**\n\n```sql\nALTER TABLE dbo.MergeBin ADD IsNike BIT NULL;\n```\n',
      )
      writeFileSync(join(repo, 'docs', 'MDP-1', 'ship', 'teams-post.md'), 'MDP-1 Shipped\n\ndone\n')
      rig.service.configure({
        chat: rig.teams,
        config: {
          watchedChannels: ['team > c1', 'team > c2'],
          postLeadName: 'Minh Dinh',
          postGreeting: 'a {lead}, dạ ',
          dbReviewChannel: { teamName: 'Team', channelName: 'C2' },
        },
        devRepoPath: repo,
        repoLabels: {},
        timeZone: 'Asia/Ho_Chi_Minh',
      })
      return rig
    }

    it('drafts db-review.md there, greeting the tagged lead, and the ticket post elsewhere', async () => {
      const { service } = dbReviewRig()

      const review = await service.read('MDP-1', 'c2')
      const post = await service.read('MDP-1', 'c1')

      const draft = review.state === 'notPosted' ? review.draft : null
      expect(draft?.subject).toBe('MDP-1: Add a column')
      expect(draft?.body.startsWith('a Minh Dinh (Lead), dạ e thêm cột **IsNike**')).toBe(true)
      expect(draft?.bodyHtml).toContain('ALTER TABLE dbo.MergeBin ADD IsNike BIT NULL;')
      expect(draft?.lead).toEqual(LEAD)
      expect(post.state === 'notPosted' && post.draft.subject).toBe('MDP-1 Shipped')
    })

    it('draft() with the channel reloads the same db-review draft', async () => {
      const { service } = dbReviewRig()

      const draft = await service.draft('MDP-1', 'c2')

      expect(draft.subject).toBe('MDP-1: Add a column')
    })

    it('posting the schema change does not mark the ticket post as posted', async () => {
      const { service } = dbReviewRig()

      const sent = await service.write.post('MDP-1', {
        channelId: 'c2',
        subject: 'MDP-1: Add a column',
        draft: { html: '<p>x</p>', mentions: [] },
        confirm: false,
      })
      const post = await service.read('MDP-1', 'c1')

      expect(sent !== 'invalid' && sent.ok).toBe(true)
      expect(post.state === 'notPosted' && post.posted).toBe(false)
    })
  })

  it('opens the first ticket chat when no post exists', async () => {
    const { teams, service } = serviceRig(['c1'])
    teams.chats.push({ id: 'chat-9', topic: 'MDP-10 other' }, { id: 'chat-1', topic: 'MDP-1 talk' })
    teams.chatThreads.set('chat-1', {
      conversationId: 'chat-1',
      rootId: '',
      messages: [teamsMessage('m1')],
      isChat: true,
    })

    const view = await service.read('MDP-1', '')

    expect(view.state === 'thread' && view.conversationId).toBe('chat-1')
    expect(view.state === 'thread' && view.options.map((option) => option.id)).toEqual([
      'c1',
      'chat-1',
    ])
  })

  it('reads a chosen ticket chat, and a foreign conversation goes back to the default post', async () => {
    const { teams, service } = serviceRig(['c1'], indexedOwnPost('c1', 'r1'))
    teams.threads.set('c1|r1', threadOf('c1', 'r1'))
    teams.chats.push({ id: 'chat-1', topic: 'MDP-1 talk' })
    teams.chatThreads.set('chat-1', {
      conversationId: 'chat-1',
      rootId: '',
      messages: [teamsMessage('m1')],
      isChat: true,
    })

    const chat = await service.read('MDP-1', 'chat-1')
    const foreign = await service.read('MDP-1', 'chat-other')

    expect(chat.state === 'thread' && chat.thread.isChat).toBe(true)
    expect(threadIn(foreign)).toEqual({ conversationId: 'c1', rootId: 'r1' })
  })

  it('reports signedOut when the session is gone', async () => {
    const { teams, service } = serviceRig(['c1'])
    teams.signedOut = true

    expect((await service.read('MDP-1', '')).state).toBe('signedOut')
    expect(service.status()).toEqual({ configured: true, signedIn: false })
  })

  it('reports notConfigured without a client', async () => {
    const { service } = serviceRig(['c1'])
    service.configure({
      chat: null,
      config: {
        watchedChannels: [],
        postLeadName: null,
        postGreeting: null,
        dbReviewChannel: null,
      },
      devRepoPath: null,
      repoLabels: {},
      timeZone: 'UTC',
    })

    expect((await service.read('MDP-1', '')).state).toBe('notConfigured')
  })
})

describe('TeamsService new messages', () => {
  it('a new message gets no reaction, and a free Claude suggests replies, a busy one once its turn ends', async () => {
    const { teams, service, claude } = serviceRig(['c1'], indexedOwnPost('c1', 'r1'))
    teams.threads.set('c1|r1', threadOf('c1', 'r1', teamsMessage('m1', { senderId: 'qc' })))

    await service.onNewMessages([{ ticketKey: 'MDP-1', conversationId: 'c1', messageId: 'm1' }])
    expect(teams.reactions).toEqual([])
    expect(claude.prompts).toEqual([])

    claude.idle = true
    await service.retryAnalyses()
    await service.retryAnalyses()
    expect(claude.prompts).toHaveLength(1)
    expect(claude.prompts[0]).toMatch(/MDP-1-analysis-.*\.md/)
  })
})

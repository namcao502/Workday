import { expect, it } from 'vitest'
import { chatCutPoint } from './transcriptCut.js'

function line(
  type: string,
  uuid: string,
  parentUuid: string | null,
  extra: Readonly<Record<string, unknown>> = {},
): string {
  return JSON.stringify({ type, uuid, parentUuid, ...extra })
}

const CHAT = [
  line('attachment', 'hook', null),
  line('user', 'u1', 'hook'),
  line('assistant', 'a1', 'u1'),
  line('attachment', 'h1', 'a1'),
  'half a li',
  line('user', 'u2', 'h1'),
  line('assistant', 'a2', 'u2'),
]

it('a prompt is cut at the last line before it, and the first one starts a new chat', () => {
  expect(chatCutPoint(CHAT, 'u2')).toEqual({ keepTo: 'h1' })
  // Only a hook's line comes before it: there is no conversation to keep.
  expect(chatCutPoint(CHAT, 'u1')).toEqual({ keepTo: null })
})

it('cannot cut at a prompt sent mid-turn, one that is not there, or one before a compaction', () => {
  const queued = line('attachment', 'q1', 'a2')
  expect(chatCutPoint([...CHAT, queued], 'q1')).toBeNull()
  expect(chatCutPoint(CHAT, 'nope')).toBeNull()
  const compacted = [
    ...CHAT,
    line('system', 'b1', null, { subtype: 'compact_boundary' }),
    line('user', 's1', 'b1'),
    line('user', 'u3', 's1'),
  ]
  expect(chatCutPoint(compacted, 'u2')).toBeNull()
  expect(chatCutPoint(compacted, 'u3')).toEqual({ keepTo: 's1' })
})

it('keeps the parent when only the tail of a long transcript was read', () => {
  expect(chatCutPoint(CHAT.slice(3), 'u2')).toEqual({ keepTo: 'h1' })
})

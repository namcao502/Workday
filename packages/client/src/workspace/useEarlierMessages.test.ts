import type { ChatMessage, ChatPage } from '@workmate/core'
import { expect, it } from 'vitest'
import { followLatest, type History } from './useEarlierMessages.js'

function rows(...ids: readonly number[]): readonly ChatMessage[] {
  return ids.map((id) => ({
    id,
    role: 'user',
    text: String(id),
    toolName: null,
    toolDetail: null,
    isError: false,
    at: null,
    uuid: null,
    status: null,
    output: null,
    edit: null,
    todos: null,
    isImage: false,
  }))
}

function view(ids: readonly number[], transcript = 'a.jsonl'): ChatPage {
  return { transcript, messages: rows(...ids), hasMore: true }
}

const HISTORY: History = { latest: view([3, 4]), messages: rows(1, 2), hasMore: true }

function idsAfter(latest: ChatPage): readonly number[] | undefined {
  return followLatest(HISTORY, latest)?.messages.map((message) => message.id)
}

it('keeps the rows the chat view lets go of', () => {
  expect(idsAfter(view([4, 5]))).toEqual([1, 2, 3])
})

it('keeps the same rows as they are, so the chat is not drawn again', () => {
  expect(followLatest(HISTORY, view([3, 4, 5]))?.messages).toBe(HISTORY.messages)
})

it('gives way to a view that reaches further back after a rewind', () => {
  expect(idsAfter(view([2, 3]))).toEqual([1])
})

it('is dropped for another conversation, a view with everything, or a gap', () => {
  expect(followLatest(HISTORY, view([3, 4], 'b.jsonl'))).toBeNull()
  expect(followLatest(HISTORY, { ...view([1, 2, 3]), hasMore: false })).toBeNull()
  expect(followLatest(HISTORY, view([8, 9]))).toBeNull()
})

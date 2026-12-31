import { appendFileSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import type { ChatPage } from '@workmate/core'
import { CHAT_PAGE_SIZE, readChat, readEarlierChat } from './chatReader.js'

const line = (text: string): string =>
  `${JSON.stringify({ type: 'user', uuid: text, message: { content: text } })}\n`

it('a transcript that grew shows the new message, and an unchanged one is served again', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'workmate-chat-')), 's.jsonl')
  writeFileSync(path, line('one'))
  const first = readChat(path, null, false)
  expect(readChat(path, null, false).messages).toEqual(first.messages)
  appendFileSync(path, line('two'))
  expect(readChat(path, null, false).messages.map((message) => message.text)).toEqual([
    'one',
    'two',
  ])
})

async function readAll(path: string): Promise<{ texts: (string | null)[]; pages: number }> {
  let page: ChatPage = readChat(path, null, false)
  let messages = page.messages
  let pages = 1
  while (page.hasMore) {
    page = await readEarlierChat(path, null, messages[0]?.id ?? 0)
    messages = [...page.messages, ...messages]
    pages += 1
  }
  return { texts: messages.map((message) => message.text), pages }
}

it('pages back to the first prompt without a gap or a repeat', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'workmate-chat-')), 's.jsonl')
  const all = Array.from({ length: CHAT_PAGE_SIZE * 2 + 5 }, (_, index) => `p${String(index)}`)
  writeFileSync(path, all.map(line).join(''))
  expect(await readAll(path)).toEqual({ texts: all, pages: 3 })
})

it('pages back through a file too big to read whole, past long lines with nothing to show', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'workmate-chat-')), 's.jsonl')
  const silent = `${JSON.stringify({ type: 'progress', data: 'x'.repeat(9 * 1024 * 1024) })}\n`
  writeFileSync(path, [line('one'), silent, line('two'), silent, silent, line('three')].join(''))
  expect((await readAll(path)).texts).toEqual(['one', 'two', 'three'])
})

it('never parts a prompt from its images at the edge of a page', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'workmate-chat-')), 's.jsonl')
  const image = { type: 'image', source: { type: 'base64' } }
  const withImage = JSON.stringify({
    type: 'user',
    message: { content: [image, { type: 'text', text: 'look' }] },
  })
  const rest = Array.from({ length: CHAT_PAGE_SIZE - 1 }, (_, index) => line(String(index)))
  writeFileSync(path, [line('first'), `${withImage}\n`, ...rest].join(''))
  const [first] = readChat(path, null, false).messages
  expect(first?.isImage).toBe(true)
})

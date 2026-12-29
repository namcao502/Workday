import type { ChatMessage } from '@workmate/core'
import { describe, expect, it } from 'vitest'
import {
  answerLine,
  changedFiles,
  chatItems,
  latestTodos,
  stepCount,
  taskMs,
  taskOutcome,
  taskParts,
  type ChatTask,
} from './taskModel.js'

function row(
  line: number,
  role: ChatMessage['role'],
  text: string | null,
  extra: Partial<ChatMessage> = {},
): ChatMessage {
  return {
    id: line * 100,
    role,
    text,
    toolName: role === 'tool' ? 'Bash' : null,
    toolDetail: null,
    isError: false,
    at: null,
    uuid: null,
    status: null,
    output: role === 'tool' ? 'ok' : null,
    edit: null,
    todos: null,
    isImage: false,
    ...extra,
  }
}

const texts = (rows: readonly ChatMessage[]): readonly (string | null)[] =>
  rows.map((message) => message.text)

describe('chatItems', () => {
  it('groups each request with what Claude did for it', () => {
    const items = chatItems([
      row(1, 'assistant', 'cut off start'),
      row(2, 'user', '[Image]', { isImage: true }),
      { ...row(2, 'user', 'look'), id: 201 },
      row(3, 'tool', null),
      row(4, 'assistant', 'seen'),
      row(5, 'user', 'next'),
    ])
    expect(items.map((item) => item.kind)).toEqual(['rows', 'task', 'task'])
    const task = items[1] as ChatTask
    expect(texts(task.prompt)).toEqual(['[Image]', 'look'])
    expect(task.replies).toHaveLength(2)
  })

  it('goes on with the same request after a compaction, and keeps an analysis out of it', () => {
    const items = chatItems([
      row(1, 'user', 'do it'),
      row(2, 'notice', 'Conversation compacted'),
      row(3, 'user', 'This session is being continued from a previous conversation that ran out'),
      row(4, 'assistant', 'done'),
      row(5, 'user', 'Read C:/tmp/teams-tasks/A-1-analysis-1.md and do the analysis it asks for.'),
      row(6, 'assistant', '{}'),
    ])
    expect(items.map((item) => item.kind)).toEqual(['task', 'rows'])
    expect((items[0] as ChatTask).replies).toHaveLength(3)
  })
})

describe('taskParts', () => {
  it('shows the answer and folds the steps with the talk between them', () => {
    const parts = taskParts([
      row(1, 'assistant', 'let me look'),
      row(2, 'tool', null),
      row(3, 'assistant', 'answer'),
    ])
    expect(texts(parts.shown)).toEqual(['answer'])
    expect(parts.work).toHaveLength(2)
  })

  it('folds nothing without a step', () => {
    expect(taskParts([row(1, 'assistant', 'answer')]).work).toEqual([])
  })

  it('folds an error Claude went on after, and keeps the one that stopped it', () => {
    const recovered = row(1, 'notice', 'Claude sign-in expired', { isError: true })
    const last = row(5, 'notice', 'API Error: 529', { isError: true })
    const parts = taskParts([recovered, row(2, 'tool', null), row(3, 'assistant', 'half'), last])
    expect(parts.work).toContain(recovered)
    expect(texts(parts.shown)).toEqual(['half', 'API Error: 529'])

    const talkOnly = taskParts([recovered, row(3, 'assistant', 'answer')])
    expect(talkOnly.work).toEqual([recovered])
    expect(texts(talkOnly.shown)).toEqual(['answer'])

    // A background task ending is not Claude going on.
    const stopped = taskParts([last, row(6, 'tool', null, { toolName: 'Agent', output: null })])
    expect(texts(stopped.shown)).toEqual(['API Error: 529'])
  })

  it('does not fold the answer a background task came in after', () => {
    const parts = taskParts([
      row(2, 'tool', null),
      row(3, 'assistant', 'the real answer'),
      row(4, 'tool', null, { toolName: 'Agent', output: null }),
      row(5, 'assistant', 'the build finished too'),
    ])
    expect(texts(parts.shown)).toEqual(['the real answer', 'the build finished too'])
  })

  it('keeps the last words in view while Claude works', () => {
    const replies = [row(1, 'assistant', 'running the tests'), row(2, 'tool', null)]
    expect(texts(taskParts(replies).shown)).toEqual(['running the tests'])
  })
})

it('adds up the lines per file, and leaves out a failed edit', () => {
  const edit = { oldText: 'a', newText: 'b', added: 2, removed: 1 }
  const files = changedFiles([
    row(1, 'tool', null, { toolDetail: 'src/a.ts', edit }),
    row(2, 'tool', null, { toolDetail: 'src/a.ts', edit }),
    row(3, 'tool', null, { toolDetail: 'src/b.ts', edit: { ...edit, added: null } }),
    row(4, 'tool', null, { toolDetail: 'src/c.ts', edit, isError: true }),
  ])
  expect(files.map(({ name, added, removed }) => [name, added, removed])).toEqual([
    ['a.ts', 4, 2],
    ['b.ts', null, 1],
  ])
  expect(files[0]?.edits).toHaveLength(2)
})

it('tells how a request ended', () => {
  expect(taskOutcome([row(1, 'assistant', 'x')])).toBe('done')
  expect(taskOutcome([row(1, 'notice', '[Request interrupted by user]')])).toBe('stopped')
  expect(taskOutcome([row(1, 'notice', 'API Error', { isError: true })])).toBe('failed')
  expect(taskOutcome([row(1, 'tool', null)])).toBe('open')
  expect(taskOutcome([])).toBe('open')
})

it('measures from the request to its last row', () => {
  const task = (at: string | null): ChatTask => ({
    kind: 'task',
    id: 1,
    prompt: [row(1, 'user', 'x', { at: '2026-12-23T10:00:00Z' })],
    replies: [row(2, 'assistant', 'y', { at })],
  })
  expect(taskMs(task('2026-12-23T10:01:30Z'))).toBe(90_000)
  expect(taskMs(task(null))).toBeNull()
})

it('takes the first line of prose of the answer as plain text', () => {
  const line = (text: string): string | null => answerLine([row(1, 'assistant', text)])
  expect(line('## Title\n\n- **Done**, see [`a.ts`](src/a.ts).\nmore')).toBe('Done, see a.ts.')
  expect(line('```\ncode')).toBe('code')
  expect(answerLine([])).toBeNull()
})

it('reads the newest checklist and counts the steps', () => {
  const todos = [{ text: 'a', status: 'pending' as const }]
  const rows = [row(1, 'tool', null, { todos }), row(2, 'tool', null), row(3, 'assistant', 'x')]
  expect(latestTodos(rows)).toEqual(todos)
  expect(stepCount(rows)).toBe(2)
})

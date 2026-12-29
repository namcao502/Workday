import { act, fireEvent, render, screen } from '@testing-library/react'
import type { ChatMessage } from '@workmate/core'
import { afterEach, expect, it } from 'vitest'
import { isChatDetailKey, setChatDetail, toggleChatDetail } from './chatDetail.js'
import { ChatTasks } from './ChatTasks.js'

afterEach(() => {
  act(() => {
    setChatDetail('short')
  })
})

function message(id: number, role: ChatMessage['role'], text: string | null): ChatMessage {
  return {
    id,
    role,
    text,
    toolName: role === 'tool' ? 'Read' : null,
    toolDetail: role === 'tool' ? 'a.ts' : null,
    isError: false,
    at: null,
    uuid: null,
    status: null,
    output: null,
    edit: null,
    todos: null,
    isImage: false,
  }
}

const MESSAGES = [
  message(1, 'user', 'check it'),
  message(2, 'tool', null),
  message(3, 'assistant', 'Fine.'),
]

it('Full opens the steps of every chat at once; a line can still be folded by hand', () => {
  render(
    <>
      <ChatTasks session="a" messages={MESSAGES} />
      <ChatTasks session="b" messages={MESSAGES} />
    </>,
  )
  expect(screen.queryAllByText('a.ts')).toHaveLength(0)
  const [line] = screen.getAllByRole('button', { name: /1 steps/ })
  fireEvent.click(line as HTMLElement)
  expect(screen.getAllByText('a.ts')).toHaveLength(1)
  act(toggleChatDetail)
  expect(screen.getAllByText('a.ts')).toHaveLength(2)
  fireEvent.click(screen.getAllByRole('button', { name: /1 steps/ })[0] as HTMLElement)
  expect(screen.getAllByText('a.ts')).toHaveLength(1)
})

it('Ctrl+O is the key, not with Shift', () => {
  expect(isChatDetailKey(new KeyboardEvent('keydown', { key: 'o', ctrlKey: true }))).toBe(true)
  expect(
    isChatDetailKey(new KeyboardEvent('keydown', { key: 'O', ctrlKey: true, shiftKey: true })),
  ).toBe(false)
  expect(isChatDetailKey(new KeyboardEvent('keydown', { key: 'o' }))).toBe(false)
})

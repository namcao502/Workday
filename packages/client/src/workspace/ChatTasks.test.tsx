import { fireEvent, render, screen } from '@testing-library/react'
import type { ChatMessage } from '@workmate/core'
import { describe, expect, it } from 'vitest'
import { ChatTasks } from './ChatTasks.js'

function message(role: ChatMessage['role'], text: string, isError = false, id = 1): ChatMessage {
  return {
    id,
    role,
    text,
    toolName: null,
    toolDetail: null,
    isError,
    at: null,
    uuid: null,
    status: null,
    output: null,
    edit: null,
    todos: null,
    isImage: false,
  }
}

it('wraps a long unbroken prompt inside its bubble', () => {
  render(
    <ChatTasks session="claude" messages={[message('user', 'C:\\a\\very\\long\\path\\file.md')]} />,
  )
  expect(screen.getByText('C:\\a\\very\\long\\path\\file.md')).toHaveClass('wrap-anywhere')
})

it('shows the interrupt marker as a translated status line', () => {
  render(
    <ChatTasks session="claude" messages={[message('notice', '[Request interrupted by user]')]} />,
  )
  expect(screen.getByText('Stopped by you')).toBeInTheDocument()
  expect(screen.queryByText('[Request interrupted by user]')).toBeNull()
})

it('turns an expired sign-in error into an alert with the fix', () => {
  const error = 'Failed to authenticate. API Error: 401 OAuth access token has expired.'
  render(<ChatTasks session="claude" messages={[message('notice', error, true)]} />)
  expect(screen.getByText('Claude sign-in expired')).toBeInTheDocument()
  expect(screen.getByText(/type \/login/)).toBeInTheDocument()
})

it('keeps any other error as a plain red line', () => {
  render(
    <ChatTasks
      session="claude"
      messages={[message('notice', 'API Error: 529 overloaded', true)]}
    />,
  )
  expect(screen.queryByText('Claude sign-in expired')).toBeNull()
  expect(screen.getByText('API Error: 529 overloaded')).toHaveClass('text-danger')
})

it('folds an automatic Teams analysis turn into one line that opens on demand', () => {
  const prompt =
    'Read C:\\Users\\me\\AppData\\Roaming\\Workmate\\tmp\\teams-tasks\\MDP-1-analysis-20261126-071032-980.md and do the analysis it asks for.'
  const answer = [
    '```json',
    '{"request": "r1", "issues": [{"text": "A", "status": "open"}, {"text": "B", "status": "fixed"}], "diagnosis": "d", "nextStep": "n", "replies": []}',
    '```',
  ].join('\n')
  render(
    <ChatTasks
      session="claude"
      messages={[
        message('user', prompt, false, 1),
        message('tool', 'Read', false, 2),
        message('assistant', answer, false, 3),
        message('user', 'thanks', false, 4),
      ]}
    />,
  )
  expect(screen.getByText(prompt)).not.toBeVisible()
  const fold = screen.getByRole('button', { name: /Teams analysis: 2 issue\(s\), 1 open/ })
  expect(screen.getByText('thanks')).toBeInTheDocument()
  fireEvent.click(fold)
  expect(screen.getByText(prompt)).toBeVisible()
})

it('folds back-to-back analysis turns into one line with their count', () => {
  const prompt = (stamp: string): string =>
    `Read C:/data/tmp/teams-tasks/MDP-1-analysis-${stamp}.md and do the analysis it asks for.`
  render(
    <ChatTasks
      session="claude"
      messages={[
        message('user', prompt('1'), false, 1),
        message('assistant', 'one', false, 2),
        message('user', prompt('2'), false, 3),
        message('assistant', 'two', false, 4),
        message('user', prompt('3'), false, 5),
        message('assistant', 'three', false, 6),
        message('user', 'mine', false, 7),
      ]}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: /3 Teams analyses/ }))
  expect(screen.getAllByRole('button', { name: /^Teams analysis/ })).toHaveLength(3)
  expect(screen.getByText('mine')).toBeInTheDocument()
})

it('folds the summary Claude Code sends after a compaction into one line that opens on demand', () => {
  const summary =
    'This session is being continued from a previous conversation that ran out of context. The summary below covers the earlier portion.\n\nSummary: ship MDP-1'
  render(
    <ChatTasks
      session="claude"
      messages={[
        message('notice', 'Conversation compacted', false, 1),
        message('user', summary, false, 2),
        message('assistant', 'Continuing.', false, 3),
      ]}
    />,
  )
  expect(screen.getByText(/Summary: ship MDP-1/)).not.toBeVisible()
  const fold = screen.getByRole('button', { name: /Summary of the earlier conversation/ })
  fireEvent.click(fold)
  expect(screen.getByText(/Summary: ship MDP-1/)).toBeVisible()
  expect(screen.getByText('Continuing.')).toBeInTheDocument()
})

it('a pasted image shows as a picture of what was sent, and opens in the viewer', () => {
  const pasted: ChatMessage = { ...message('user', '[Image]', false, 4200), isImage: true }
  render(<ChatTasks session="claude" messages={[pasted, message('user', 'look', false, 4201)]} />)
  const picture = screen.getByRole('img', { name: 'Pasted image' })
  expect(picture.getAttribute('src')).toBe('/api/workspace/sessions/claude/chat/images/4200')
  expect(screen.queryByText('[Image]')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Open the pasted image' }))
  expect(screen.getByRole('dialog', { name: 'Image viewer' })).toBeInTheDocument()
})

describe('the work log', () => {
  const at = (minute: number): string => `2026-12-22T10:0${String(minute)}:00Z`
  const edit = { oldText: 'before', newText: 'after', added: 3, removed: 1 }
  const step: ChatMessage = {
    ...message('tool', '', false, 300),
    text: null,
    toolName: 'Edit',
    toolDetail: 'src/a.ts',
    edit,
    at: at(2),
  }
  const request = (start: number, ask: string, answer: string): readonly ChatMessage[] => [
    { ...message('user', ask, false, start), at: at(1) },
    { ...step, id: start + 100 },
    { ...message('assistant', answer, false, start + 200), at: at(4) },
  ]

  it('shows the request, what it took, the answer, and the edits of a file on a click', () => {
    render(<ChatTasks session="claude" messages={request(100, 'fix it', 'Fixed.')} />)
    expect(screen.getByText('Fixed.')).toBeInTheDocument()
    expect(screen.getByText('Done in 3m 00s')).toBeInTheDocument()
    expect(screen.queryByText('after')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^a\.ts/ }))
    expect(screen.getByText('after')).toBeInTheDocument()
  })

  it('folds all but the two newest requests to what was asked, until a click', () => {
    render(
      <ChatTasks
        session="claude"
        messages={[
          ...request(100, 'one', 'First **result**.\n\nThe details.'),
          ...request(1000, 'two', 'Second.'),
          ...request(2000, 'three', 'Third.'),
        ]}
      />,
    )
    expect(screen.getByText('one')).toBeInTheDocument()
    expect(screen.queryByText(/First/)).toBeNull()
    expect(screen.queryByText('The details.')).toBeNull()
    fireEvent.click(screen.getByText('one'))
    expect(screen.getByText('The details.')).toBeInTheDocument()
  })

  it('marks only the newest request while Claude works, without an end', () => {
    const { container } = render(
      <ChatTasks
        session="claude"
        live
        messages={[...request(100, 'one', 'First.'), message('user', 'two', false, 900), step]}
      />,
    )
    expect(container.querySelectorAll('[data-live="true"]')).toHaveLength(1)
    expect(screen.getAllByText(/^Done/)).toHaveLength(1)
  })

  it('leaves the live steps to the line under the chat when there is one', () => {
    const messages = [message('user', 'two', false, 900), step]
    const { rerender } = render(<ChatTasks session="claude" live messages={messages} />)
    expect(screen.getByText('1 steps')).toBeInTheDocument()
    rerender(<ChatTasks session="claude" live statusBelow messages={messages} />)
    expect(screen.queryByText('1 steps')).toBeNull()
  })
})

it('a folded request that ended in an error, or was stopped, says so', () => {
  render(
    <ChatTasks
      session="claude"
      messages={[
        message('user', 'first', false, 1),
        message('notice', 'API Error: 529 overloaded', true, 2),
        message('user', 'second', false, 3),
        message('notice', '[Request interrupted by user]', false, 4),
        message('user', 'third', false, 5),
        message('assistant', 'fine', false, 6),
      ]}
    />,
  )
  for (const button of screen.getAllByRole('button', { name: 'Show or fold this request' })) {
    if (button.getAttribute('aria-expanded') === 'true') {
      fireEvent.click(button)
    }
  }
  expect(screen.getAllByText('Ended with an error')).toHaveLength(1)
  expect(screen.getAllByText('Stopped')).toHaveLength(1)
})

import { fireEvent, render, screen } from '@testing-library/react'
import type { ChatMessage } from '@workmate/core'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { WorkStatus } from './WorkStatus.js'

const NOW = '2026-12-23T10:00:42Z'

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(NOW) })
})

afterEach(() => {
  vi.useRealTimers()
})

const BASE: ChatMessage = {
  id: 100,
  role: 'user',
  text: 'ship it',
  toolName: null,
  toolDetail: null,
  isError: false,
  at: '2026-12-23T10:00:00Z',
  uuid: null,
  status: null,
  output: null,
  edit: null,
  todos: null,
  isImage: false,
}

const TOOL: ChatMessage = { ...BASE, id: 200, role: 'tool', text: null, toolName: 'Bash' }

it('names the running step, the time so far and the checklist', () => {
  const todos = [
    { text: 'split the commits', status: 'completed' as const },
    { text: 'run the tests', status: 'in_progress' as const },
  ]
  render(
    <WorkStatus
      waiting={false}
      messages={[
        BASE,
        { ...TOOL, toolName: 'TodoWrite', todos },
        { ...TOOL, id: 300, toolDetail: 'npm test', status: 'running' },
      ]}
    />,
  )
  expect(screen.getByRole('status')).toHaveTextContent('Bash npm test')
  expect(screen.getByText('0:42')).toBeInTheDocument()
  expect(screen.queryByText('run the tests')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Checklist 1/2' }))
  expect(screen.getByText('run the tests')).toBeInTheDocument()
})

it('shows no time of the request before while the new one is not in the transcript', () => {
  render(<WorkStatus waiting messages={[BASE, { ...TOOL, status: 'running' }]} />)
  expect(screen.getByRole('status')).toHaveTextContent('Thinking...')
  expect(screen.queryByText('0:42')).toBeNull()
})

it('counts the steps so far and opens them', () => {
  render(
    <WorkStatus
      waiting={false}
      messages={[BASE, { ...TOOL, toolDetail: 'npm run lint' }, { ...TOOL, id: 300 }]}
    />,
  )
  expect(screen.queryByText('npm run lint')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '2 steps' }))
  expect(screen.getByText('npm run lint')).toBeInTheDocument()
})

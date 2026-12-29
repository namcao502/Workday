import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client.js'
import { actionErrorText } from '../api/useWork.js'
import { LoadError } from './LoadError.js'

describe('actionErrorText', () => {
  it('a server failure names its status and where the cause is logged', () => {
    expect(actionErrorText(new ApiError(500, '/api/board'))).toBe(
      'The Workmate server hit an error (500). If it happens again, the cause is in %AppData%\\Workmate\\desktop\\server.log on the PC.',
    )
  })

  it('a refusal with no code names only its status', () => {
    expect(actionErrorText(new ApiError(404, '/api/board'))).toBe(
      'The Workmate server hit an error (404)',
    )
  })

  it('says the server is unreachable when no response came', () => {
    expect(actionErrorText(new TypeError('Failed to fetch'))).toBe(
      'Could not reach the Workmate server',
    )
  })

  it('uses the refusal the server named', () => {
    expect(actionErrorText(new ApiError(502, '/api/board', 'jiraUnreachable'))).toBe(
      'Jira could not be reached',
    )
  })
})

describe('LoadError', () => {
  it('says what failed and retries from its button', () => {
    const onRetry = vi.fn()
    render(<LoadError error={new ApiError(500, '/api/board')} onRetry={onRetry} />)
    expect(
      screen.getByText(/^Could not load this page: The Workmate server hit an error \(500\)\. If/),
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(onRetry).toHaveBeenCalledOnce()
  })
})

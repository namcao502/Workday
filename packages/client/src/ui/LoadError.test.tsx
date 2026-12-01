import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client.js'
import { actionErrorText } from '../api/useWork.js'
import { LoadError } from './LoadError.js'

describe('actionErrorText', () => {
  it('names a server error by its status', () => {
    expect(actionErrorText(new ApiError(500, '/api/board'))).toBe(
      'The Workday server hit an error (500)',
    )
  })

  it('says the server is unreachable when no response came', () => {
    expect(actionErrorText(new TypeError('Failed to fetch'))).toBe(
      'Could not reach the Workday server',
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
      screen.getByText('Could not load this page: The Workday server hit an error (500)'),
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(onRetry).toHaveBeenCalledOnce()
  })
})

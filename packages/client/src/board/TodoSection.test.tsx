import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { TodoSection } from './TodoSection.js'

afterEach(() => {
  vi.unstubAllGlobals()
})

function onPhone(): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('max-width'),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }))
}

it('a phone cuts a long list and shows all of it on request', () => {
  onPhone()
  render(<TodoSection count={5}>items</TodoSection>)
  const toggle = screen.getByRole('button', { name: 'Show all 5' })
  expect(screen.getByText('items')).toHaveClass('overflow-hidden')
  fireEvent.click(toggle)
  expect(screen.getByText('items')).not.toHaveClass('overflow-hidden')
  expect(screen.getByRole('button', { name: 'Show less' })).toBeInTheDocument()
})

it('a short list on a phone, and any list on the PC, has no such button', () => {
  const { unmount } = render(<TodoSection count={5}>items</TodoSection>)
  expect(screen.queryByRole('button')).toBeNull()
  unmount()
  onPhone()
  render(<TodoSection count={2}>items</TodoSection>)
  expect(screen.queryByRole('button')).toBeNull()
})

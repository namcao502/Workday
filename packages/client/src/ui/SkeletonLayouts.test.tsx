import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import {
  SkeletonCardGrid,
  SkeletonChat,
  SkeletonMessages,
  SkeletonPanes,
  SkeletonReport,
  SkeletonSections,
  SkeletonTable,
  SkeletonTicketCards,
} from './SkeletonLayouts.js'

it('every layout keeps its label for screen readers and hides its shapes', () => {
  const { container } = render(
    <>
      <SkeletonTable label="table" />
      <SkeletonTicketCards label="cards" />
      <SkeletonCardGrid label="grid" />
      <SkeletonReport label="report" />
      <SkeletonSections label="sections" />
      <SkeletonPanes label="panes" />
      <SkeletonChat label="chat" />
      <SkeletonMessages label="messages" />
    </>,
  )
  for (const label of [
    'table',
    'cards',
    'grid',
    'report',
    'sections',
    'panes',
    'chat',
    'messages',
  ]) {
    expect(screen.getByText(label)).toHaveClass('sr-only')
  }
  const shapes = container.querySelectorAll('.animate-pulse')
  expect(shapes.length).toBeGreaterThan(0)
  shapes.forEach((shape) => {
    expect(shape).toHaveAttribute('aria-hidden', 'true')
  })
})

it('the table draws a header and one row per requested row, each with a key pill and the short columns', () => {
  const { container } = render(<SkeletonTable label="loading" rows={3} columns={2} />)
  const rows = container.querySelectorAll('.border-t')
  expect(rows).toHaveLength(3)
  // A pill, the summary, then the two short columns.
  expect(rows[0]?.querySelectorAll('.animate-pulse')).toHaveLength(4)
  expect(rows[0]?.querySelector('.rounded-full')).not.toBeNull()
})

it('the phone board draws one card per ticket', () => {
  const { container } = render(<SkeletonTicketCards label="loading" count={2} />)
  expect(container.querySelectorAll('.p-3')).toHaveLength(2)
})

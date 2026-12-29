import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { stageText, WaitedDays } from './ticketStageText.js'

it('says the stage, how long, and who it waits for', () => {
  expect(stageText({ stage: 'review', waitsFor: 'reviewer', days: 5 })).toBe(
    'Review, 5 workday(s), waits for the reviewer',
  )
  expect(stageText({ stage: 'code', waitsFor: 'you', days: null })).toBe('Code, waits for you')
})

it('a long wait is bold, a short one muted, an unknown one left out', () => {
  const { container, rerender } = render(
    <WaitedDays stage={{ stage: 'review', waitsFor: 'reviewer', days: 98 }} />,
  )
  expect(screen.getByText('98d')).toHaveClass('font-semibold')
  rerender(<WaitedDays stage={{ stage: 'review', waitsFor: 'reviewer', days: 5 }} />)
  expect(screen.getByText('5d')).toHaveClass('text-muted')
  rerender(<WaitedDays stage={{ stage: 'code', waitsFor: 'you', days: null }} />)
  expect(container).toBeEmptyDOMElement()
})

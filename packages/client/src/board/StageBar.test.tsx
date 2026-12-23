import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { StageBar } from './StageBar.js'

it('fills the bar up to the stage and says it in words', () => {
  render(<StageBar stage={{ stage: 'review', waitsFor: 'reviewer', days: 5 }} />)
  const bar = screen.getByRole('img', { name: 'Review, 5 workday(s), waits for the reviewer' })
  expect(bar.querySelectorAll('.bg-info')).toHaveLength(2)
})

it('turns orange while the ticket waits for you', () => {
  render(<StageBar stage={{ stage: 'code', waitsFor: 'you', days: null }} />)
  const bar = screen.getByRole('img', { name: 'Code, waits for you' })
  expect(bar.querySelectorAll('.bg-warning')).toHaveLength(1)
})

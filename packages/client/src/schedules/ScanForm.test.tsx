import { screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { renderWithQuery } from '../testSupport.js'
import { ScanForm } from './ScanForm.js'

it('the schedule switch has a line of its own; day and start time share the next, under a Day label', () => {
  renderWithQuery(<ScanForm config={null} />)
  const toggle = screen.getByRole('switch', { name: 'Run on schedule' })
  const days = screen.getByRole('radiogroup', { name: 'Day' })
  const toggleRow = toggle.closest('[data-form-row]')
  const dayRow = days.closest('[data-form-row]')
  expect(toggleRow).not.toBeNull()
  expect(dayRow).not.toBe(toggleRow)
  expect(dayRow).toHaveTextContent(/^Day/)
  expect(dayRow?.contains(screen.getByRole('button', { name: /Start time/ }))).toBe(true)
})

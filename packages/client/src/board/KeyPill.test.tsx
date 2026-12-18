import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { KeyPill } from './KeyPill.js'

it('centers the key on its capitals: the line box trimmed to cap height, in a fixed 28px chip', () => {
  render(<KeyPill ticketKey="MDP-1" url="https://example.atlassian.net/browse/MDP-1" />)
  const label = screen.getByText('MDP-1')
  expect(label).toHaveClass('[text-box:trim-both_cap_alphabetic]')
  expect(label.closest('.key-pill')).toHaveClass('h-7')
})

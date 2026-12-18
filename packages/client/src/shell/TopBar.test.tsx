import { expect, it } from 'vitest'
import { renderWithQuery } from '../testSupport.js'
import { TopBar } from './TopBar.js'

it('centers the page actions in the top bar, without cutting them off when they overflow', () => {
  let slot: HTMLDivElement | null = null
  renderWithQuery(
    <TopBar
      slotRef={(element) => {
        slot = element
      }}
    />,
  )
  expect(slot).not.toBeNull()
  expect(slot).toHaveClass('justify-center-safe')
})

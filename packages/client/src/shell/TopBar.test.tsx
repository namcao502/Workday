import { expect, it } from 'vitest'
import { renderWithQuery } from '../testSupport.js'
import { TopBar } from './TopBar.js'

function renderSlot(): HTMLDivElement {
  const holder: { slot: HTMLDivElement | null } = { slot: null }
  renderWithQuery(
    <TopBar
      slotRef={(element) => {
        holder.slot = element
      }}
    />,
  )
  if (holder.slot === null) {
    throw new Error('no slot')
  }
  return holder.slot
}

it('centers the page actions in the top bar, without cutting them off when they overflow', () => {
  expect(renderSlot()).toHaveClass('justify-center-safe')
})

it('centers the slot on the whole bar: equal columns on both sides, the bell and status in the right one', () => {
  const slot = renderSlot()
  const header = slot.parentElement
  expect(header).toHaveClass('grid', 'grid-cols-[1fr_auto_1fr]')
  // An empty column on the left balances the right one, so the bell does not pull the middle to the left.
  expect(slot.previousElementSibling).toBeEmptyDOMElement()
  expect(slot.nextElementSibling).toContainElement(document.querySelector('header button'))
})


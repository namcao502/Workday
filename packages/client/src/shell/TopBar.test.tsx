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

it('on a phone the slot takes the whole width left of the bell, so more tabs fit', () => {
  const slot = renderSlot()
  expect(slot.parentElement).toHaveClass('max-[719px]:grid-cols-[minmax(0,1fr)_auto]')
  expect(slot.previousElementSibling).toHaveClass('max-[719px]:hidden')
  expect(slot).toHaveClass('max-[719px]:justify-start')
})

it('keeps clear of the iPhone status bar, where a tap does not reach the page', () => {
  const header = renderSlot().parentElement
  expect(header).toHaveClass(
    'pt-[env(safe-area-inset-top)]',
    'h-[calc(3.5rem+env(safe-area-inset-top))]',
  )
})

it('has no window buttons, even in the desktop shell: the window lives full screen', () => {
  window.__workmateDesktop = true
  try {
    renderSlot()
    for (const name of ['Minimize', 'Maximize', 'Restore', 'Close']) {
      expect(document.querySelector(`header button[aria-label="${name}"]`)).toBeNull()
    }
  } finally {
    delete window.__workmateDesktop
  }
})

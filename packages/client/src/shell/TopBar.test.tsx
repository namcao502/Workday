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

it('gives the page the bar from its left edge to the bell', () => {
  const slot = renderSlot()
  expect(slot).toHaveClass('min-w-0', 'flex-1')
  expect(slot.previousElementSibling).toBeNull()
  expect(slot.nextElementSibling).toContainElement(document.querySelector('header button'))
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

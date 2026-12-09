import { render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { stubMatchMedia } from '../testSupport.js'
import { HeaderSlotContext } from './HeaderSlot.js'
import { Page, PageHeading } from './Page.js'

afterEach(() => {
  vi.unstubAllGlobals()
})

function renderInShell(phoneActionsBelow: boolean): HTMLElement {
  const slot = document.createElement('div')
  document.body.append(slot)
  render(
    <HeaderSlotContext.Provider value={slot}>
      <Page
        title="Insights"
        phoneActionsBelow={phoneActionsBelow}
        actions={<button>Refresh</button>}
      >
        <p>body</p>
      </Page>
    </HeaderSlotContext.Provider>,
  )
  return slot
}

it('keeps title and actions in the top bar on a wide screen', () => {
  stubMatchMedia(false)
  const slot = renderInShell(true)
  expect(slot).toHaveTextContent('Insights')
  expect(slot).toHaveTextContent('Refresh')
})

it('moves the actions under the top bar on a phone when the page asks for it', () => {
  stubMatchMedia(true)
  const slot = renderInShell(true)
  expect(slot).toHaveTextContent('Insights')
  expect(slot).not.toHaveTextContent('Refresh')
  expect(screen.getByRole('button', { name: 'Refresh' })).toBeInTheDocument()
})

it('shows a smaller title on a phone, so the top bar says where you are', () => {
  stubMatchMedia(true)
  const slot = renderInShell(false)
  const title = screen.getByRole('heading', { level: 1, name: 'Insights' })
  expect(title).not.toHaveClass('sr-only')
  expect(title).not.toHaveClass('heading-page')
  expect(slot).toContainElement(title)
})

it('a page whose top bar is full keeps the title for screen readers only on a phone', () => {
  stubMatchMedia(true)
  const slot = document.createElement('div')
  document.body.append(slot)
  render(
    <HeaderSlotContext.Provider value={slot}>
      <PageHeading title="Workspace" titleOnPhone={false} actions={<button>Tab</button>} />
    </HeaderSlotContext.Provider>,
  )
  expect(screen.getByRole('heading', { level: 1, name: 'Workspace' })).toHaveClass('sr-only')
})

it('shows the title on a wide screen', () => {
  stubMatchMedia(false)
  renderInShell(false)
  expect(screen.getByRole('heading', { level: 1, name: 'Insights' })).not.toHaveClass('sr-only')
})

it('leaves the actions in the top bar on a phone by default', () => {
  stubMatchMedia(true)
  const slot = renderInShell(false)
  expect(slot).toHaveTextContent('Refresh')
})

it('moves the actions under the top bar from 720 to 1023px too, keeping the title visible', () => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query === '(max-width: 1023px)',
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  )
  const slot = renderInShell(true)
  expect(slot).toHaveTextContent('Insights')
  expect(slot).not.toHaveTextContent('Refresh')
  expect(slot.querySelector('h1')).not.toHaveClass('sr-only')
})

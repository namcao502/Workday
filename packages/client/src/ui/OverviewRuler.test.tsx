import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { OverviewRuler } from './OverviewRuler.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

// jsdom lays nothing out: give every element the scroll and box height a pane would have.
function contentHeight(scroll: number, client: number): void {
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(scroll)
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(client)
}

it('draws a mark per change and a click scrolls the pane there', () => {
  contentHeight(1000, 300)
  const scroller = createRef<HTMLDivElement>()
  render(
    <div>
      <div ref={scroller} />
      <OverviewRuler
        scroller={scroller}
        marks={[
          { kind: 'added', top: 0.5, height: 0.1 },
          { kind: 'removed', top: 0.1, height: 0.05 },
        ]}
      />
    </div>,
  )
  const marks = screen.getAllByRole('button', { name: /Go to the (added|removed) lines/ })
  expect(marks).toHaveLength(2)
  expect(marks[0]?.style.top).toBe('50%')
  const element = scroller.current as HTMLDivElement
  fireEvent.click(marks[0] as HTMLElement)
  expect(element.scrollTop).toBe(400)
})

it('a diff that fits without scrolling draws no ruler: there is nowhere to jump', () => {
  contentHeight(200, 300)
  const scroller = createRef<HTMLDivElement>()
  render(
    <div>
      <div ref={scroller} />
      <OverviewRuler scroller={scroller} marks={[{ kind: 'added', top: 0.5, height: 0.1 }]} />
    </div>,
  )
  expect(screen.queryByRole('button', { name: /Go to the added lines/ })).not.toBeInTheDocument()
})

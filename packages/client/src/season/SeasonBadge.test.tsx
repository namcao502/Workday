import { SEASONS } from '@workday/core'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { Sidebar } from '../shell/Sidebar.js'
import { SeasonBadge } from './SeasonBadge.js'
import { onSeasonBurst } from './seasonBurst.js'
import { seasonScene, seasonStrip } from './seasonScenes.js'

it('draws nothing when no season is shown', () => {
  const { container } = render(<SeasonBadge season={null} collapsed={false} moving={false} />)
  expect(container).toBeEmptyDOMElement()
})

it('a wide sidebar gets the wide scene, named by its season', () => {
  render(<SeasonBadge season="tet" collapsed={false} moving={false} />)
  const badge = screen.getByTestId('season-badge')
  expect(badge).toHaveAttribute('data-variant', 'wide')
  expect(badge).toHaveAttribute('title', 'Lunar New Year')
  expect(badge.querySelector('svg')).toHaveAttribute('viewBox', '0 0 184 180')
})

it('a collapsed sidebar gets a tall strip, about four buttons high like the wide scene', () => {
  render(<SeasonBadge season="winter" collapsed moving={false} />)
  const badge = screen.getByTestId('season-badge')
  expect(badge).toHaveAttribute('data-variant', 'strip')
  expect(badge.querySelector('svg')).toHaveAttribute('viewBox', '0 0 40 180')
})

it('the motifs sway only when the season effects are full', () => {
  const { rerender } = render(<SeasonBadge season="autumn" collapsed={false} moving />)
  expect(screen.getByTestId('season-badge')).toHaveClass('season-badge--moving')
  rerender(<SeasonBadge season="autumn" collapsed={false} moving={false} />)
  expect(screen.getByTestId('season-badge')).not.toHaveClass('season-badge--moving')
})

it('every season has its own scene and strip', () => {
  expect(new Set(SEASONS.map(seasonScene)).size).toBe(SEASONS.length)
  expect(new Set(SEASONS.map(seasonStrip)).size).toBe(SEASONS.length)
})

it('the sidebar shows the season right above Settings', () => {
  render(<Sidebar current="tickets" onSelect={() => {}} season="spring" seasonMoving={false} />)
  const badge = screen.getByTestId('season-badge')
  const settings = screen.getByRole('button', { name: 'Settings' })
  expect(badge.compareDocumentPosition(settings) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(badge.nextElementSibling?.contains(settings)).toBe(true)
})

it('Christmas is drawn as a red and white striped candy cane', () => {
  for (const markup of [seasonScene('christmas'), seasonStrip('christmas')]) {
    expect(markup).toContain("data-motif='candy-cane'")
    // Round caps would cover the white gaps between the stripes.
    expect(markup).toContain("stroke-dasharray='1.4 1.4' stroke-linecap='butt'")
  }
})

it('the hover title counts down to the next festival', () => {
  const { rerender } = render(
    <SeasonBadge season="christmas" collapsed={false} moving={false} today="2026-12-02" />,
  )
  const title = (): string | null => screen.getByTestId('season-badge').getAttribute('title')
  expect(title()).toBe('Christmas\n23 days to Christmas')
  rerender(<SeasonBadge season="winter" collapsed={false} moving={false} today="2027-02-05" />)
  expect(title()).toBe('Winter\nLunar New Year is tomorrow')
  rerender(<SeasonBadge season="tet" collapsed={false} moving={false} today="2027-02-06" />)
  expect(title()).toBe('Lunar New Year\nLunar New Year is today')
})

it('a click on the picture asks for a burst of the season', () => {
  const listener = vi.fn()
  const stop = onSeasonBurst(listener)
  render(<SeasonBadge season="spring" collapsed moving={false} />)
  fireEvent.click(screen.getByTestId('season-badge'))
  expect(listener).toHaveBeenCalledTimes(1)
  stop()
})

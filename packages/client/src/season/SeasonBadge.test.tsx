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
  expect(badge).not.toHaveAttribute('title')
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
  // The badge sits in the tooltip's span, whose next sibling holds Settings.
  expect(badge.parentElement?.nextElementSibling?.contains(settings)).toBe(true)
})

it('Christmas is drawn as a red and white striped candy cane', () => {
  for (const markup of [seasonScene('christmas'), seasonStrip('christmas')]) {
    expect(markup).toContain("data-motif='candy-cane'")
    // Round caps would cover the white gaps between the stripes.
    expect(markup).toContain("stroke-dasharray='1.4 1.4' stroke-linecap='butt'")
  }
})

// The app's own tooltip, not the browser's title: hover the picture and read the hint.
async function hoverHint(): Promise<string | null> {
  fireEvent.pointerMove(document.body, { pointerType: 'mouse' })
  fireEvent.pointerEnter(screen.getByTestId('season-badge'), { pointerType: 'mouse' })
  return (await screen.findByRole('tooltip')).textContent
}

it('the hover hint names the season and counts down to the next festival', async () => {
  const cases = [
    ['christmas', '2026-12-02', 'Christmas\n23 days to Christmas'],
    ['winter', '2027-02-05', 'Winter\nLunar New Year is tomorrow'],
    ['tet', '2027-02-06', 'Lunar New Year\nLunar New Year is today'],
  ] as const
  for (const [season, today, hint] of cases) {
    const { unmount } = render(
      <SeasonBadge season={season} collapsed={false} moving={false} today={today} />,
    )
    expect(await hoverHint()).toBe(hint)
    unmount()
  }
})

it('a click on the picture asks for a burst of the season', () => {
  const listener = vi.fn()
  const stop = onSeasonBurst(listener)
  render(<SeasonBadge season="spring" collapsed moving={false} />)
  fireEvent.click(screen.getByTestId('season-badge'))
  expect(listener).toHaveBeenCalledTimes(1)
  stop()
})

it('each season moves in its own way: leaves, snow and rain fall, bulbs twinkle, the sun turns, the boat bobs', () => {
  for (const season of ['autumn', 'winter', 'rain'] as const) {
    expect(seasonScene(season)).toContain("class='season-fall'")
    expect(seasonStrip(season)).toContain("class='season-fall'")
  }
  // Only the small petals fall; the blossoms stay on their branch.
  for (const season of ['spring', 'tet'] as const) {
    const scene = seasonScene(season)
    expect(scene).toContain("class='season-fall'")
    expect(scene.split("class='season-fall'").length).toBeLessThan(
      scene.split("class='season-motif'").length,
    )
  }
  expect(seasonScene('christmas')).toContain("class='season-bulb'")
  expect(seasonScene('summer')).toContain("class='season-motif season-spin'")
  expect(seasonScene('summer')).toContain("class='season-bob'")
  expect(seasonScene('midautumn')).toContain("class='season-glow'")
})

it('every scene is clipped to the rounded frame, so a band drawn to the edge keeps the corners round', () => {
  for (const season of SEASONS) {
    for (const markup of [seasonScene(season), seasonStrip(season)]) {
      expect(markup).toMatch(
        /<clipPath id='season-frame-(\d+)'><rect width='\1' [^>]*rx='12'\/><\/clipPath>/,
      )
      expect(markup).toMatch(/<g clip-path='url\(#season-frame-\d+\)'>/)
    }
  }
})

it('rain falls from under the clouds into the ground: both are drawn over the drops, which stop at the ground', () => {
  for (const markup of [seasonScene('rain'), seasonStrip('rain')]) {
    const lastDrop = markup.lastIndexOf("class='season-fall'")
    expect(markup.indexOf("data-part='clouds'")).toBeGreaterThan(lastDrop)
    expect(markup.indexOf("data-part='ground'")).toBeGreaterThan(lastDrop)
    // Each drop's run, in picture coordinates: from inside the clouds to inside the ground, never off the picture.
    const runs = [
      ...markup.matchAll(
        /--fall-from:(-?[\d.]+)px;--fall-to:(-?[\d.]+)px;[^>]*><g transform='translate\([\d.]+ ([\d.]+)\)/g,
      ),
    ]
    expect(runs.length).toBeGreaterThan(0)
    for (const [, from, to, y] of runs) {
      expect(Number(y) + Number(from)).toBeGreaterThanOrEqual(0)
      expect(Number(y) + Number(to)).toBeLessThanOrEqual(165)
    }
  }
})

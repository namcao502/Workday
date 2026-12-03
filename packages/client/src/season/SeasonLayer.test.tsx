import { act, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { stubMatchMedia } from '../testSupport.js'
import { effectLevel } from './effectLevel.js'
import { SeasonLayer } from './SeasonLayer.js'
import { requestSeasonBurst } from './seasonBurst.js'

afterEach(() => {
  vi.unstubAllGlobals()
})

it('draws nothing when no season is on', () => {
  const { container } = render(<SeasonLayer season={null} level="full" dark={false} />)
  expect(container).toBeEmptyDOMElement()
})

it('draws the particles over the panes, taking no click, and no backdrop tint', () => {
  stubMatchMedia(false)
  const { container } = render(<SeasonLayer season="winter" level="full" dark={false} />)
  const canvas = screen.getByTestId('season-canvas')
  expect(canvas.parentElement).toHaveClass('z-20', 'pointer-events-none')
  expect(container.querySelector('.season-backdrop')).toBeNull()
})

it('hangs nothing along the edges, festivals included', () => {
  stubMatchMedia(false)
  const { container } = render(<SeasonLayer season="christmas" level="full" dark={false} />)
  expect(container.querySelector('.season-garland')).toBeNull()
})

it('draws nothing when the system asks for reduced motion', () => {
  stubMatchMedia(true)
  const { container } = render(<SeasonLayer season="christmas" level="full" dark={false} />)
  expect(container).toBeEmptyDOMElement()
})

it('the light level keeps the particles', () => {
  stubMatchMedia(false)
  render(<SeasonLayer season="tet" level="light" dark={false} />)
  expect(screen.getByTestId('season-canvas')).toBeInTheDocument()
})

it('summer has particles by day (sun motes) and by night (fireflies)', () => {
  stubMatchMedia(false)
  const { rerender } = render(<SeasonLayer season="summer" level="full" dark={false} />)
  expect(screen.getByTestId('season-canvas')).toBeInTheDocument()
  rerender(<SeasonLayer season="summer" level="full" dark />)
  expect(screen.getByTestId('season-canvas')).toBeInTheDocument()
})

it('effects off draws nothing', () => {
  stubMatchMedia(false)
  const { container } = render(<SeasonLayer season="christmas" level="off" dark={false} />)
  expect(container).toBeEmptyDOMElement()
})

it('auto effects are full on a wide screen and light on a phone; a pick wins', () => {
  expect(effectLevel('auto', false)).toBe('full')
  expect(effectLevel('auto', true)).toBe('light')
  expect(effectLevel(undefined, true)).toBe('light')
  expect(effectLevel('off', false)).toBe('off')
  expect(effectLevel('full', true)).toBe('full')
})

it('a burst adds a dense flurry for a few seconds, then takes it away', () => {
  vi.useFakeTimers()
  stubMatchMedia(false)
  render(<SeasonLayer season="autumn" level="light" dark={false} />)
  expect(screen.queryByTestId('season-burst')).toBeNull()
  act(() => {
    requestSeasonBurst()
  })
  expect(screen.getByTestId('season-burst')).toHaveClass('pointer-events-none')
  act(() => {
    vi.advanceTimersByTime(3500)
  })
  expect(screen.queryByTestId('season-burst')).toBeNull()
  vi.useRealTimers()
})

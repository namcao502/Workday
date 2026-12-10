import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseIdleExitMinutes, watchIdle } from './idleExit.js'

describe('parseIdleExitMinutes', () => {
  it('reads a positive whole number of minutes', () => {
    expect(parseIdleExitMinutes('30')).toBe(30)
  })

  it('is off when unset, empty, zero, negative or not a whole number', () => {
    for (const value of [undefined, '', '0', '-5', '1.5', 'abc']) {
      expect(parseIdleExitMinutes(value)).toBeNull()
    }
  })
})

describe('watchIdle', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('calls onIdle once no request came for the given minutes', () => {
    const onIdle = vi.fn()
    watchIdle(10, onIdle)

    vi.advanceTimersByTime(9 * 60_000)
    expect(onIdle).not.toHaveBeenCalled()
    vi.advanceTimersByTime(2 * 60_000)
    expect(onIdle).toHaveBeenCalledOnce()

    vi.advanceTimersByTime(30 * 60_000)
    expect(onIdle).toHaveBeenCalledOnce()
  })

  it('a request starts the wait over', () => {
    const onIdle = vi.fn()
    const touch = watchIdle(10, onIdle)

    vi.advanceTimersByTime(8 * 60_000)
    touch()
    vi.advanceTimersByTime(8 * 60_000)
    expect(onIdle).not.toHaveBeenCalled()
    vi.advanceTimersByTime(3 * 60_000)
    expect(onIdle).toHaveBeenCalledOnce()
  })
})

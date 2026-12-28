import { act, renderHook } from '@testing-library/react'
import { expect, it } from 'vitest'
import { forgetKept, useKeptState } from './useKeptState.js'

it('keeps its state after the component is gone, one per key', () => {
  const first = renderHook(({ key }) => useKeptState(key, 'new'), { initialProps: { key: 'a' } })
  act(() => {
    first.result.current[1]('typed')
  })
  first.rerender({ key: 'b' })
  expect(first.result.current[0]).toBe('new')
  first.unmount()
  expect(renderHook(() => useKeptState('a', 'new')).result.current[0]).toBe('typed')
  forgetKept('a')
  expect(renderHook(() => useKeptState('a', 'new')).result.current[0]).toBe('new')
})

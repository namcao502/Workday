import { useState } from 'react'

const kept = new Map<string, unknown>()

// State that outlives its component until the page is closed: a view left and opened again is as it was. A new key
// loads that key's own state. Each key must always hold the same type.
export function useKeptState<T>(key: string, initial: T): readonly [T, (next: T) => void] {
  const read = (): T => (kept.has(key) ? (kept.get(key) as T) : initial)
  const [state, setState] = useState(() => ({ key, value: read() }))
  return [
    state.key === key ? state.value : read(),
    (value) => {
      kept.set(key, value)
      setState({ key, value })
    },
  ]
}

// Between tests, which share the page.
export function forgetAllKept(): void {
  kept.clear()
}

export function forgetKept(key: string): void {
  kept.delete(key)
}

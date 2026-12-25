import { afterEach, expect, it, vi } from 'vitest'
import { createDraftStore } from './draftStore.js'

interface Draft {
  readonly text: string
  readonly picture: string
}

// A new store over the same localStorage is what a refresh or a restart gives.
function openStore(): ReturnType<typeof createDraftStore<Draft>> {
  return createDraftStore<Draft>({
    prefix: 'test.draft.',
    toStored: ({ text }) => (text === '' ? null : text),
    fromStored: (value) => (typeof value === 'string' ? { text: value, picture: '' } : null),
  })
}

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

it('keeps a draft whole in the page and its text over a restart', () => {
  const store = openStore()
  store.keep('a', { text: 'half a line', picture: 'png' })
  expect(store.read('a')).toEqual({ text: 'half a line', picture: 'png' })
  expect(store.read('b')).toBeNull()
  expect(openStore().read('a')).toEqual({ text: 'half a line', picture: '' })
})

it('forgets a draft in both places', () => {
  const store = openStore()
  store.keep('a', { text: 'x', picture: '' })
  store.forget('a')
  expect(store.read('a')).toBeNull()
  expect(localStorage.length).toBe(0)
})

it('starts empty on a stored value that is not ours', () => {
  localStorage.setItem('test.draft.a', '{broken')
  localStorage.setItem('test.draft.b', '{"text":1}')
  expect(openStore().read('a')).toBeNull()
  expect(openStore().read('b')).toBeNull()
})

it('still keeps the draft in the page when the storage is full', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('QuotaExceededError')
  })
  const store = openStore()
  store.keep('a', { text: 'x', picture: '' })
  expect(store.read('a')?.text).toBe('x')
})

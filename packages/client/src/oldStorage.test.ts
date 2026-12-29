import { afterEach, expect, it } from 'vitest'
import { adoptOldStorage } from './oldStorage.js'

afterEach(() => {
  localStorage.clear()
})

it('moves what was kept under the old name, and never over a newer value', () => {
  localStorage.setItem('workday.theme', 'dark')
  localStorage.setItem('workday.chatDraft.MDP-1', 'half')
  localStorage.setItem('workday.split.MDP-1', '0.3')
  localStorage.setItem('workmate.split.MDP-1', '0.6')
  localStorage.setItem('other', 'x')
  adoptOldStorage(localStorage)
  expect(Object.fromEntries(Object.entries(localStorage))).toEqual({
    'workmate.theme': 'dark',
    'workmate.chatDraft.MDP-1': 'half',
    'workmate.split.MDP-1': '0.6',
    other: 'x',
  })
})

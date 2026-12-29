import { beforeEach, expect, it, vi } from 'vitest'

beforeEach(() => {
  sessionStorage.clear()
  vi.resetModules()
})

it('writes each passage with its comment under it, then the typed text; a command stays first', async () => {
  const { withNotes } = await import('./chatNotes.js')
  const list = [
    { id: 1, where: null, passage: 'Step one\nStep two', comment: 'skip this' },
    { id: 2, where: 'src/a.ts:3', passage: 'Push', comment: ' not yet ' },
  ]
  const noted = '> Step one\n> Step two\n\nskip this\n\nsrc/a.ts:3\n> Push\n\nnot yet'
  expect(withNotes(list, '')).toBe(noted)
  expect(withNotes(list, 'thanks\n')).toBe(`${noted}\n\nthanks`)
  expect(withNotes(list, '/ship')).toBe(`/ship\n\n${noted}`)
  expect(withNotes([], 'hi')).toBe('hi')
})

it('keeps the notes of each session through a page refresh', async () => {
  const before = await import('./chatNotes.js')
  before.addNote('MDP-1', { where: null, passage: 'a', comment: 'first' })
  before.addNote('MDP-1', { where: null, passage: 'b', comment: 'second' })
  before.addNote('MDP-2', { where: null, passage: 'c', comment: 'other' })

  vi.resetModules()
  const after = await import('./chatNotes.js')
  expect(after.notesOf('MDP-1').map((note) => [note.id, note.comment])).toEqual([
    [1, 'first'],
    [2, 'second'],
  ])
  after.setNotes('MDP-1', [])
  expect(after.notesOf('MDP-1')).toEqual([])
  expect(after.notesOf('MDP-2')).toHaveLength(1)
})

it('starts without notes when the stored value is not ours', async () => {
  sessionStorage.setItem('workmate.chatNotes.MDP-1', '{broken')
  const { notesOf } = await import('./chatNotes.js')
  expect(notesOf('MDP-1')).toEqual([])
})

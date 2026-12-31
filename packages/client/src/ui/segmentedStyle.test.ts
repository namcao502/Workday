import { expect, it } from 'vitest'
import { segmentClass, tabClass } from './segmentedStyle.js'

it('makes a segment 32px, 36px in its padded group: the height of a default button, an input and a select', () => {
  expect(segmentClass(false).split(' ')).toContain('h-8')
  expect(segmentClass(true).split(' ')).toContain('h-8')
})

it('makes a frameless tab 36px itself, and fills only the open one', () => {
  expect(tabClass(false).split(' ')).toContain('h-9')
  expect(tabClass(true).split(' ')).toContain('bg-surface-secondary')
  expect(tabClass(false)).not.toContain('bg-')
})

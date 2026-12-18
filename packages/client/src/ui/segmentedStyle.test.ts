import { expect, it } from 'vitest'
import { segmentClass } from './segmentedStyle.js'

it('makes a segment 32px, 36px in its padded group: the height of a default button, an input and a select', () => {
  expect(segmentClass(false).split(' ')).toContain('h-8')
  expect(segmentClass(true).split(' ')).toContain('h-8')
})

import { afterEach, expect, it } from 'vitest'
import { setLanguage } from '../i18n.js'
import { jobSummaryText } from './scheduleFormat.js'

afterEach(() => {
  setLanguage('en')
})

it('a run result kept as a code reads in the app language', () => {
  setLanguage('vi')
  expect(jobSummaryText('weekend')).toBe('Cuối tuần')
  expect(jobSummaryText('2 logged, 1 kept for retry')).toBe('Đã log 2, giữ lại 1 để thử lại')
})

it('no result and an unknown one pass through', () => {
  expect(jobSummaryText(null)).toBe('')
  expect(jobSummaryText('something else')).toBe('something else')
})

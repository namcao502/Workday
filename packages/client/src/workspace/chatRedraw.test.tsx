import { render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { dateFormatter, setLanguage } from '../i18n.js'
import { ChatMarkdown } from './ChatRows.js'

afterEach(() => {
  setLanguage('en')
})

it('the same reply drawn twice, and drawn again later, shows its markdown each time', () => {
  const text = '**bold** and `code`'
  const { unmount } = render(
    <>
      <ChatMarkdown text={text} />
      <ChatMarkdown text={text} />
    </>,
  )
  expect(screen.getAllByText('bold').map((item) => item.tagName)).toEqual(['STRONG', 'STRONG'])
  unmount()
  render(<ChatMarkdown text={text} />)
  expect(screen.getByText('bold').tagName).toBe('STRONG')
})

it('a date formatter is made once per locale and options', () => {
  const options = { hour: '2-digit' } as const
  expect(dateFormatter('en-US', options)).toBe(dateFormatter('en-US', { ...options }))
  expect(dateFormatter('en-US', options)).not.toBe(dateFormatter('vi-VN', options))
  expect(dateFormatter('en-US', options)).not.toBe(dateFormatter('en-US', { minute: '2-digit' }))
})

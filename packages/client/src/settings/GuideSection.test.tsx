import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { setLanguage } from '../i18n.js'
import { ShortcutsHost } from '../shell/ShortcutsHost.js'
import { GuideSection } from './GuideSection.js'

afterEach(() => {
  setLanguage('en')
})

it('GuideSection shows the Vietnamese guide when the language is vi', () => {
  setLanguage('vi')
  render(<GuideSection />)
  expect(screen.getByRole('heading', { name: 'Đi lại trong app' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: 'Hướng dẫn' })).toBeInTheDocument()
})

it('GuideSection shows the English guide by default', () => {
  render(<GuideSection />)
  expect(screen.getByRole('heading', { name: 'Getting around' })).toBeInTheDocument()
})

it('the Keyboard shortcuts button opens the shortcut list', async () => {
  render(
    <>
      <GuideSection />
      <ShortcutsHost />
    </>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Keyboard shortcuts' }))
  expect(await screen.findByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument()
})

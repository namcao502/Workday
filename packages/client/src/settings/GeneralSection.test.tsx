import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { jsonResponse, renderWithQuery, sentJson, settingsView, stubFetch } from '../testSupport.js'
import { GeneralSection } from './GeneralSection.js'

afterEach(() => {
  vi.unstubAllGlobals()
})

it('picking a theme saves it', async () => {
  const fetchMock = stubFetch(() => jsonResponse(settingsView()))
  renderWithQuery(<GeneralSection settings={settingsView()} />)
  fireEvent.click(screen.getByRole('radio', { name: 'Light' }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
  expect(sentJson(fetchMock)).toEqual({ theme: 'light' })
})

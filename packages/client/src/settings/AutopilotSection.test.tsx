import { DEFAULT_AUTOPILOT_CONFIG } from '@workday/core'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { jsonResponse, renderWithQuery, sentJson, settingsView, stubFetch } from '../testSupport.js'
import { AutopilotSection } from './AutopilotSection.js'

afterEach(() => {
  vi.unstubAllGlobals()
})

it('saves the whole agent config when a mode or the limit changes', async () => {
  const fetchMock = stubFetch(() => jsonResponse(settingsView()))
  renderWithQuery(<AutopilotSection settings={settingsView()} />)

  fireEvent.click(screen.getAllByRole('radio', { name: 'Ask' })[0] as HTMLElement)
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalled()
  })
  expect(sentJson(fetchMock)).toEqual({
    autopilot: {
      ...DEFAULT_AUTOPILOT_CONFIG,
      modes: { refreshBehind: 'ask', refreshConflict: 'auto' },
    },
  })

  fireEvent.click(screen.getByRole('switch', { name: /Ask before everything/ }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

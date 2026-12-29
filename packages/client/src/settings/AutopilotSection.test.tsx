import { DEFAULT_AUTOPILOT_CONFIG } from '@workmate/core'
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
      modes: { ...DEFAULT_AUTOPILOT_CONFIG.modes, refreshBehind: 'ask' },
    },
  })

  fireEvent.click(screen.getByRole('switch', { name: /Ask before everything/ }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

it('turning the agent off saves it and hides the rest', async () => {
  const fetchMock = stubFetch(() => jsonResponse(settingsView()))
  renderWithQuery(<AutopilotSection settings={settingsView()} />)

  fireEvent.click(screen.getByRole('switch', { name: /Agent on/ }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalled()
  })

  expect(sentJson(fetchMock)).toEqual({
    autopilot: { ...DEFAULT_AUTOPILOT_CONFIG, enabled: false },
  })
  expect(screen.queryByRole('switch', { name: /Ask before everything/ })).toBeNull()
})

it('saves the pr-refresh threshold and the work hours switch', async () => {
  const fetchMock = stubFetch(() => jsonResponse(settingsView()))
  renderWithQuery(<AutopilotSection settings={settingsView()} />)

  fireEvent.click(screen.getByRole('radio', { name: '50 commits' }))
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalled()
  })
  expect(sentJson(fetchMock)).toEqual({ autopilot: { ...DEFAULT_AUTOPILOT_CONFIG, minBehind: 50 } })
  expect(screen.getByRole('switch', { name: /Only in work hours/ })).toBeChecked()
})

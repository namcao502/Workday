import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse, renderRemote, renderWithQuery, stubFetch } from '../testSupport.js'
import { ChatMarkdown } from './ChatRows.js'

const PATH = 'C:\\Users\\Nam Nguyen\\icons\\tray.png'
const TEXT = `See \`${PATH}\` and \`npm run build\`.`

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('a full path in the chat', () => {
  it('shows the file in Explorer on a click; other code stays plain', async () => {
    const fetchMock = stubFetch(() => jsonResponse({ ok: true }))
    renderWithQuery(<ChatMarkdown text={TEXT} />)
    fireEvent.click(screen.getByRole('button', { name: /tray\.png/ }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/workspace/reveal',
        expect.objectContaining({ method: 'POST', body: JSON.stringify({ path: PATH }) }),
      )
    })
    expect(screen.queryByRole('button', { name: 'npm run build' })).toBeNull()
  })

  it('asks the desktop shell to let Explorer rise, never to raise VS Code', async () => {
    stubFetch(() => jsonResponse({ ok: true }))
    const postMessage = vi.fn()
    vi.stubGlobal('chrome', { webview: { postMessage } })
    renderWithQuery(<ChatMarkdown text={TEXT} />)
    fireEvent.click(screen.getByRole('button', { name: /tray\.png/ }))
    await waitFor(() => {
      expect(postMessage).toHaveBeenCalledWith({ type: 'explorer', action: 'allowForeground' })
    })
    expect(postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'editor' }))
  })

  it('is struck through when there is nothing left to show', async () => {
    stubFetch(() => jsonResponse({ ok: false }))
    renderWithQuery(<ChatMarkdown text={TEXT} />)
    const button = screen.getByRole('button', { name: /tray\.png/ })
    fireEvent.click(button)
    await waitFor(() => {
      expect(button.className).toContain('line-through')
    })
  })

  it('a server that cannot do it says so, without calling the path missing', async () => {
    stubFetch(() => jsonResponse({ error: 'Not found' }, 404))
    renderWithQuery(<ChatMarkdown text={TEXT} />)
    const button = screen.getByRole('button', { name: /tray\.png/ })
    fireEvent.click(button)
    await waitFor(() => {
      expect(button.dataset['failed']).toBe('true')
    })
    expect(button.className).not.toContain('line-through')
  })

  it('stays plain text on a phone, which cannot open the PC Explorer', () => {
    stubFetch(() => jsonResponse({ ok: true }))
    renderRemote(<ChatMarkdown text={TEXT} />)
    expect(screen.queryByRole('button', { name: /tray\.png/ })).toBeNull()
    expect(screen.getByText(PATH)).toBeTruthy()
  })
})

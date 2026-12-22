import { afterEach, expect, it, vi } from 'vitest'
import { jsonResponse, stubFetch } from '../testSupport.js'
import type { MenuTarget } from './contextMenu.js'
import { runMenuItem } from './contextMenuActions.js'

afterEach(() => {
  vi.unstubAllGlobals()
})

const ON_FILE: MenuTarget = {
  file: { tabId: 'MDP-1', group: 'wt0', path: 'src/a.ts' },
  editable: null,
  selectedText: '',
  link: null,
  imageSource: null,
}

it('shows a tree file in Explorer and opens it in VS Code', async () => {
  const fetchMock = stubFetch(() => jsonResponse({ ok: true }))

  await runMenuItem('revealFile', ON_FILE)
  await runMenuItem('openFileInVsCode', ON_FILE)

  const calls = fetchMock.mock.calls.map(([url, init]) => [url, init?.body])
  expect(calls).toEqual([
    [
      '/api/workspace/reveal-file',
      JSON.stringify({ tabId: 'MDP-1', group: 'wt0', path: 'src/a.ts' }),
    ],
    ['/api/workspace/vscode', JSON.stringify({ tabId: 'MDP-1', group: 'wt0', path: 'src/a.ts' })],
  ])
})

it('says so when Explorer could not be opened', async () => {
  stubFetch(() => jsonResponse({ ok: false }))

  await expect(runMenuItem('revealFile', ON_FILE)).rejects.toThrow(/Could not open Explorer/)
})

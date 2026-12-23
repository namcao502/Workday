import { QueryClient } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { queryKeys } from '../api/client.js'
import { jsonResponse, stubFetch } from '../testSupport.js'
import { menuTargetOf, type MenuTarget } from './contextMenu.js'
import { QUOTE_EVENT, runMenuItem, TAB_MENU_EVENT } from './contextMenuActions.js'

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

const queryClient = new QueryClient()

const ON_FILE: MenuTarget = {
  ...menuTargetOf(null),
  file: { tabId: 'MDP-1', group: 'wt0', path: 'src/a.ts' },
}

function stubClipboard(): ReturnType<typeof vi.fn> {
  const writeText = vi.fn(() => Promise.resolve())
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  return writeText
}

function targetIn(html: string, selector: string): MenuTarget {
  document.body.innerHTML = html
  return menuTargetOf(document.querySelector(selector))
}

it('shows a tree file in Explorer and opens it in VS Code', async () => {
  const fetchMock = stubFetch(() => jsonResponse({ ok: true }))

  await runMenuItem('revealFile', ON_FILE, queryClient)
  await runMenuItem('openFileInVsCode', ON_FILE, queryClient)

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

  await expect(runMenuItem('revealFile', ON_FILE, queryClient)).rejects.toThrow(
    /Could not open Explorer/,
  )
})

it('copies the full path the server answers, and the path inside the group as it is', async () => {
  const fetchMock = stubFetch(() => jsonResponse({ path: 'C:\\wt\\src\\a.ts' }))
  const writeText = stubClipboard()

  await runMenuItem('copyFilePath', ON_FILE, queryClient)
  await runMenuItem('copyRelativePath', ON_FILE, queryClient)

  expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/workspace/file-path')
  expect(writeText.mock.calls).toEqual([['C:\\wt\\src\\a.ts'], ['src/a.ts']])
})

it('copies a ticket key and its link', async () => {
  const writeText = stubClipboard()
  const target = targetIn(
    '<b id="k" data-ticket-key="MDP-1" data-ticket-url="https://jira.example/browse/MDP-1"></b>',
    '#k',
  )

  await runMenuItem('copyTicketKey', target, queryClient)
  await runMenuItem('copyTicketLink', target, queryClient)

  expect(writeText.mock.calls).toEqual([['MDP-1'], ['https://jira.example/browse/MDP-1']])
})

it('asks the tab bar to close a tab or the others, through an event on the tab', async () => {
  const target = targetIn('<div id="t" data-tab-id="MDP-1"></div>', '#t')
  const seen: unknown[] = []
  document.body.addEventListener(TAB_MENU_EVENT, (event) => {
    seen.push(event instanceof CustomEvent ? event.detail : null)
  })

  await runMenuItem('closeTab', target, queryClient)
  await runMenuItem('closeOtherTabs', target, queryClient)

  expect(seen).toEqual(['close', 'closeOthers'])
})

it('shows every folder of a tab in Explorer', async () => {
  const fetchMock = stubFetch((url) =>
    url.endsWith('/files')
      ? jsonResponse([
          { id: 'wt0', label: 'BE', root: 'C:\\be', paths: [], error: null },
          { id: 'wt1', label: 'FE', root: 'C:\\fe', paths: [], error: null },
        ])
      : jsonResponse({ ok: true }),
  )
  const target = targetIn('<div id="t" data-tab-id="MDP-1"></div>', '#t')

  await runMenuItem('revealTab', target, queryClient)

  const reveals = fetchMock.mock.calls.filter(([url]) => url === '/api/workspace/reveal-file')
  expect(reveals.map(([, init]) => init?.body)).toEqual([
    JSON.stringify({ tabId: 'MDP-1', group: 'wt0', path: '' }),
    JSON.stringify({ tabId: 'MDP-1', group: 'wt1', path: '' }),
  ])
})

it('copies a message as text or Markdown, quotes it, and rewinds through its own button', async () => {
  const writeText = stubClipboard()
  const target = targetIn(
    '<div data-chat-message="**Hi**" data-chat-rewind="true"><p id="m" data-chat-body>Hi</p>' +
      '<button data-rewind-button>rewind</button></div>',
    '#m',
  )
  const quotes: unknown[] = []
  document.body.addEventListener(QUOTE_EVENT, (event) => {
    quotes.push(event instanceof CustomEvent ? event.detail : null)
  })
  const rewind = vi.fn()
  document.querySelector('[data-rewind-button]')?.addEventListener('click', rewind)

  await runMenuItem('copyMessage', target, queryClient)
  await runMenuItem('copyMarkdown', target, queryClient)
  await runMenuItem('quoteMessage', target, queryClient)
  await runMenuItem('rewindHere', target, queryClient)

  expect(writeText.mock.calls).toEqual([['Hi'], ['**Hi**']])
  expect(quotes).toEqual(['**Hi**'])
  expect(rewind).toHaveBeenCalledOnce()
})

it('copies a code block', async () => {
  const writeText = stubClipboard()
  const target = targetIn(
    '<div data-chat-message="x"><pre><code id="c">npm test</code></pre></div>',
    '#c',
  )

  await runMenuItem('copyCode', target, queryClient)

  expect(writeText.mock.calls).toEqual([['npm test']])
})

it('marks a notice read and keeps the answer in the cache', async () => {
  const view = { notices: [], unread: 0 }
  const fetchMock = stubFetch(() => jsonResponse(view))
  const target = targetIn(
    '<li data-notice-id="7" data-notice-read="false"><b id="n"></b></li>',
    '#n',
  )

  await runMenuItem('markNoticeRead', target, queryClient)

  expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/notices/7/read')
  expect(queryClient.getQueryData(queryKeys.notices)).toEqual(view)
})

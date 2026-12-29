import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { jsonResponse, renderWithQuery, sentJson, stubFetch } from '../testSupport.js'
import { BackupSection } from './BackupSection.js'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  delete window.__workmateDesktop
  delete window.chrome
})

function type(label: string, value: string): void {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

it('export downloads the file with the typed password', async () => {
  const fetchMock = stubFetch(
    () =>
      new Response('{"format":"workmate-backup"}', {
        headers: {
          'Content-Disposition': 'attachment; filename="workmate-backup-20261120.wdbackup"',
        },
      }),
  )
  const createUrl = vi.fn(() => 'blob:x')
  Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: vi.fn() })
  const names: string[] = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    names.push(this.download)
  })
  renderWithQuery(<BackupSection />)
  type('Backup password', 'long-enough')
  type('Confirm password', 'long-enough')
  fireEvent.click(screen.getByRole('button', { name: 'Export' }))
  await waitFor(() => {
    expect(names).toEqual(['workmate-backup-20261120.wdbackup'])
  })
  expect(sentJson(fetchMock)).toEqual({ password: 'long-enough' })
  expect(createUrl).toHaveBeenCalledTimes(1)
  // The download lands silently in Downloads, so the page says where it went.
  expect(
    await screen.findByText('Saved workmate-backup-20261120.wdbackup to the Downloads folder.'),
  ).toBeInTheDocument()
})

it('mismatched passwords block export', () => {
  const fetchMock = stubFetch(() => new Response(''))
  renderWithQuery(<BackupSection />)
  type('Backup password', 'long-enough')
  type('Confirm password', 'different')
  expect(screen.getByText('The passwords do not match')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled()
  expect(fetchMock).not.toHaveBeenCalled()
})

function pickFile(): void {
  const file = new File(['{"format":"workmate-backup"}'], 'a.wdbackup')
  fireEvent.change(screen.getByLabelText('Backup file'), { target: { files: [file] } })
}

it('the backup file is chosen with a button, and the chosen name shows beside it', () => {
  stubFetch(() => new Response(''))
  renderWithQuery(<BackupSection />)
  expect(screen.getByRole('button', { name: 'Choose file' })).toBeInTheDocument()
  expect(screen.getByText('No file chosen')).toBeInTheDocument()
  pickFile()
  expect(screen.getByText('a.wdbackup')).toBeInTheDocument()
})

it('import shows the files and a restart hint', async () => {
  const fetchMock = stubFetch(() => jsonResponse({ files: ['config.json', 'master.key'] }))
  renderWithQuery(<BackupSection />)
  pickFile()
  type('File password', 'long-enough')
  fireEvent.click(screen.getByRole('button', { name: 'Import' }))
  expect(await screen.findByText(/config\.json, master\.key/)).toBeInTheDocument()
  expect(screen.getByText('Restart Workmate to apply.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Restart now' })).not.toBeInTheDocument()
  expect(sentJson(fetchMock)).toEqual({
    password: 'long-enough',
    data: '{"format":"workmate-backup"}',
  })
})

it('wrong password shows its message', async () => {
  stubFetch(() => jsonResponse({ ok: false, error: { code: 'backupWrongPassword' } }, 400))
  renderWithQuery(<BackupSection />)
  pickFile()
  type('File password', 'nope-nope')
  fireEvent.click(screen.getByRole('button', { name: 'Import' }))
  expect(await screen.findByText('Wrong password for the backup file')).toBeInTheDocument()
})

it('restart now posts the server restart message in the desktop shell', async () => {
  const postMessage = vi.fn()
  window.__workmateDesktop = true
  window.chrome = {
    webview: { postMessage, addEventListener: vi.fn(), removeEventListener: vi.fn() },
  }
  stubFetch(() => jsonResponse({ files: ['config.json'] }))
  renderWithQuery(<BackupSection />)
  pickFile()
  type('File password', 'long-enough')
  fireEvent.click(screen.getByRole('button', { name: 'Import' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Restart now' }))
  expect(postMessage).toHaveBeenCalledWith({ type: 'server', action: 'restart' })
})

it('a server failure says so and where it is logged, not that the server is unreachable', async () => {
  stubFetch(() => jsonResponse({ ok: false, error: { code: 'serverError' } }, 500))
  renderWithQuery(<BackupSection />)
  type('Backup password', 'long-enough')
  type('Confirm password', 'long-enough')
  fireEvent.click(screen.getByRole('button', { name: 'Export' }))
  expect(await screen.findByText(/hit an error \(500\).*server\.log/)).toBeInTheDocument()
})

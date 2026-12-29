import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ChangeGroupView, FileContentView, FilesGroupView } from '@workmate/core'
import type { FastifyInstance, LightMyRequestResponse } from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { buildRemoteApp, pairDevice, devTunnelHeaders } from '../testing/remoteTestApp.js'
import { buildTestApp, LOOPBACK_HEADERS, type TestApp } from '../testing/testApp.js'

const openApps: FastifyInstance[] = []

afterEach(async () => {
  await Promise.all(openApps.splice(0).map((app) => app.close()))
})

interface Setup {
  readonly testApp: TestApp
  readonly worktree: string
}

// A started MDP-1 tab: docs folder, plus a git-initialised worktree the fake service created.
async function setup(): Promise<Setup> {
  const testApp = await buildTestApp()
  openApps.push(testApp.app)
  const devRepoPath = mkdtempSync(join(tmpdir(), 'workmate-repo-'))
  mkdirSync(join(devRepoPath, 'docs', 'MDP-1'), { recursive: true })
  writeFileSync(join(devRepoPath, 'docs', 'MDP-1', 'plan.md'), '# plan')
  const worktree = join(devRepoPath, '.claude', 'worktrees', 'MDP-1')
  mkdirSync(worktree, { recursive: true })
  execFileSync('git', ['init', '-b', 'main'], { cwd: worktree, stdio: 'ignore' })
  writeFileSync(join(worktree, 'a.txt'), 'hello')
  writeFileSync(join(worktree, 'pic.png'), Buffer.from([1, 2, 3]))
  const { app } = testApp
  await app.inject({
    method: 'PUT',
    url: '/api/settings',
    headers: LOOPBACK_HEADERS,
    payload: { workspace: { devRepoPath } },
  })
  await app.inject({ method: 'POST', url: '/api/workspace/start/MDP-1', headers: LOOPBACK_HEADERS })
  return { testApp, worktree }
}

function get(app: FastifyInstance, url: string): Promise<LightMyRequestResponse> {
  return app.inject({ url, headers: LOOPBACK_HEADERS })
}

describe('workspace files routes', () => {
  it('lists docs and worktree files', async () => {
    const { testApp, worktree } = await setup()
    const reply = await get(testApp.app, '/api/workspace/tabs/MDP-1/files')
    const groups = reply.json<FilesGroupView[]>()
    expect(groups.map((group) => [group.id, group.label, group.paths])).toEqual([
      ['docs', 'Docs - MDP-1', ['plan.md']],
      ['wt0', expect.stringMatching(/^BE - /) as string, ['a.txt', 'pic.png']],
    ])
    // The worktree's own folder, so a full path in the chat maps to one of its files.
    expect(groups[1]?.root).toBe(worktree)
  })

  it('reads text, and an image as kind image', async () => {
    const { testApp } = await setup()
    const text = await get(
      testApp.app,
      '/api/workspace/tabs/MDP-1/files/content?group=wt0&path=a.txt',
    )
    expect(text.json<FileContentView>()).toEqual({ kind: 'text', text: 'hello' })
    const image = await get(
      testApp.app,
      '/api/workspace/tabs/MDP-1/files/content?group=wt0&path=pic.png',
    )
    expect(image.json<FileContentView>()).toEqual({ kind: 'image' })
  })

  it('serves an image raw with the lock-down headers; a non-image is 400', async () => {
    const { testApp } = await setup()
    const raw = await get(testApp.app, '/api/workspace/tabs/MDP-1/files/raw?group=wt0&path=pic.png')
    expect(raw.statusCode).toBe(200)
    expect(raw.headers['content-type']).toBe('image/png')
    expect(raw.headers['x-content-type-options']).toBe('nosniff')
    expect(raw.headers['content-security-policy']).toBe(
      "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    )
    expect(raw.headers['cache-control']).toBe('no-store')
    const text = await get(testApp.app, '/api/workspace/tabs/MDP-1/files/raw?group=wt0&path=a.txt')
    expect(text.statusCode).toBe(400)
  })

  it('refuses a path outside the group with 400', async () => {
    const { testApp } = await setup()
    for (const url of [
      '/api/workspace/tabs/MDP-1/files/content?group=wt0&path=../x',
      '/api/workspace/tabs/MDP-1/files/raw?group=wt0&path=../x.png',
      '/api/workspace/tabs/MDP-1/changes/diff?group=wt0&path=../x',
    ]) {
      const reply = await get(testApp.app, url)
      expect(reply.statusCode).toBe(400)
      expect(reply.json()).toEqual({ ok: false, error: { code: 'pathOutside' } })
    }
  })

  it('an unknown tab or group is 404', async () => {
    const { testApp } = await setup()
    for (const url of [
      '/api/workspace/tabs/MDP-9/files',
      '/api/workspace/tabs/MDP-9/changes',
      '/api/workspace/tabs/MDP-1/files/content?group=nope&path=a.txt',
      '/api/workspace/tabs/MDP-1/changes/diff?group=docs&path=plan.md',
    ]) {
      expect((await get(testApp.app, url)).statusCode).toBe(404)
    }
  })

  it('a worktree where git fails gets an error group', async () => {
    const { testApp } = await setup() // a repository with no commit yet
    const reply = await get(testApp.app, '/api/workspace/tabs/MDP-1/changes')
    const groups = reply.json<ChangeGroupView[]>()
    expect(groups).toHaveLength(1)
    expect(groups[0]?.error).toEqual({ code: 'gitFailed' })
  })

  it('a folder without git says so under changes, and still lists its files', async () => {
    const { testApp, worktree } = await setup()
    rmSync(join(worktree, '.git'), { recursive: true, force: true })
    const reply = await get(testApp.app, '/api/workspace/tabs/MDP-1/changes')
    const groups = reply.json<ChangeGroupView[]>()
    expect(groups).toHaveLength(1)
    expect(groups[0]?.error).toEqual({ code: 'notARepository' })
    const files = await get(testApp.app, '/api/workspace/tabs/MDP-1/files')
    const listed = files.json<FilesGroupView[]>().find((group) => group.id === 'wt0')
    expect(listed?.error).toBeNull()
    expect(listed?.paths).toEqual(['a.txt', 'pic.png'])
  })

  it('vscode opens the worktree, or a file inside it; an outside path is 400', async () => {
    const { testApp, worktree } = await setup()
    const post = (payload: Record<string, unknown>): Promise<LightMyRequestResponse> =>
      testApp.app.inject({
        method: 'POST',
        url: '/api/workspace/vscode',
        headers: LOOPBACK_HEADERS,
        payload,
      })
    expect((await post({ tabId: 'MDP-1' })).json()).toEqual({ ok: true })
    expect((await post({ tabId: 'MDP-1', group: 'wt0', path: 'a.txt' })).json()).toEqual({
      ok: true,
    })
    expect((await post({ tabId: 'MDP-1', path: '../x' })).statusCode).toBe(400)
    expect((await post({ tabId: 'MDP-9' })).statusCode).toBe(404)
    const targets = testApp.editorCommands.map((command) =>
      process.platform === 'win32' ? command.env['WORKMATE_VSCODE_TARGET'] : command.args[0],
    )
    expect(targets).toEqual([worktree, join(worktree, 'a.txt')])
  })

  it('vscode opens the project with a file of it, a docs file too; a deleted one is left out', async () => {
    const { testApp, worktree } = await setup()
    for (const [group, path] of [
      ['wt0', 'a.txt'],
      ['docs', 'plan.md'],
      ['wt0', 'gone.txt'],
    ]) {
      const reply = await testApp.app.inject({
        method: 'POST',
        url: '/api/workspace/vscode',
        headers: LOOPBACK_HEADERS,
        payload: { tabId: 'MDP-1', group, path, withProject: true },
      })
      expect(reply.json()).toEqual({ ok: true })
    }
    const opened = testApp.editorCommands.map((command) =>
      process.platform === 'win32'
        ? [command.env['WORKMATE_VSCODE_TARGET'], command.env['WORKMATE_VSCODE_TARGET_1']]
        : [command.args[0], command.args[1]],
    )
    expect(opened).toEqual([
      [worktree, join(worktree, 'a.txt')],
      [worktree, expect.stringMatching(/plan\.md$/) as string],
      [worktree, undefined],
    ])
  })

  it('reveal-file shows a worktree file or folder in Explorer; outside or unknown is refused', async () => {
    const { testApp, worktree } = await setup()
    const post = (payload: Record<string, unknown>): Promise<LightMyRequestResponse> =>
      testApp.app.inject({
        method: 'POST',
        url: '/api/workspace/reveal-file',
        headers: LOOPBACK_HEADERS,
        payload,
      })
    expect((await post({ tabId: 'MDP-1', group: 'wt0', path: 'a.txt' })).json()).toEqual({
      ok: true,
    })
    expect((await post({ tabId: 'MDP-1', group: 'wt0', path: '' })).json()).toEqual({ ok: true })
    expect((await post({ tabId: 'MDP-1', group: 'wt0', path: 'gone/deleted.txt' })).json()).toEqual(
      { ok: true },
    )
    expect((await post({ tabId: 'MDP-1', group: 'wt0', path: '../x' })).statusCode).toBe(400)
    expect((await post({ tabId: 'MDP-1', group: 'nope', path: 'a.txt' })).statusCode).toBe(404)
    expect((await post({ tabId: 'MDP-1' })).statusCode).toBe(400)
    expect(testApp.editorCommands.map((command) => [command.file, ...command.args])).toEqual([
      ['explorer.exe', `/select,"${join(worktree, 'a.txt')}"`],
      ['explorer.exe', `"${worktree}"`],
      ['explorer.exe', `"${worktree}"`],
    ])
  })

  it('file-path answers the full path of a tree file; outside or unknown is refused', async () => {
    const { testApp, worktree } = await setup()
    const post = (payload: Record<string, unknown>): Promise<LightMyRequestResponse> =>
      testApp.app.inject({
        method: 'POST',
        url: '/api/workspace/file-path',
        headers: LOOPBACK_HEADERS,
        payload,
      })
    expect((await post({ tabId: 'MDP-1', group: 'wt0', path: 'gone/b.txt' })).json()).toEqual({
      path: join(worktree, 'gone', 'b.txt'),
    })
    expect((await post({ tabId: 'MDP-1', group: 'wt0', path: '' })).json()).toEqual({
      path: worktree,
    })
    expect((await post({ tabId: 'MDP-1', group: 'wt0', path: '../x' })).statusCode).toBe(400)
    expect((await post({ tabId: 'MDP-1', group: 'nope', path: 'a.txt' })).statusCode).toBe(404)
    expect((await post({ tabId: 'MDP-1' })).statusCode).toBe(400)
  })

  it('reveal opens a folder path itself, with or without a trailing backslash', async () => {
    const { testApp, worktree } = await setup()
    const post = (path: string): Promise<LightMyRequestResponse> =>
      testApp.app.inject({
        method: 'POST',
        url: '/api/workspace/reveal',
        headers: LOOPBACK_HEADERS,
        payload: { path },
      })
    expect((await post(worktree)).json()).toEqual({ ok: true })
    expect((await post(`${worktree}\\`)).json()).toEqual({ ok: true })
    expect(testApp.editorCommands.map((command) => command.args[0])).toEqual([
      `"${worktree}"`,
      `"${worktree}"`,
    ])
  })

  it('reveal selects a file in Explorer, opens a folder whose file is gone, and refuses the rest', async () => {
    const { testApp, worktree } = await setup()
    const post = (path: unknown): Promise<LightMyRequestResponse> =>
      testApp.app.inject({
        method: 'POST',
        url: '/api/workspace/reveal',
        headers: LOOPBACK_HEADERS,
        payload: { path },
      })
    const file = join(worktree, 'a.txt')
    expect((await post(file)).json()).toEqual({ ok: true })
    expect((await post(join(worktree, 'gone.png'))).json()).toEqual({ ok: true })
    expect((await post(join(worktree, 'gone', 'deeper.png'))).json()).toEqual({ ok: false })
    expect((await post('docs/a.txt')).statusCode).toBe(400)
    expect((await post(`${worktree}\\a".txt`)).statusCode).toBe(400)
    expect((await post(42)).statusCode).toBe(400)
    expect(testApp.editorCommands.map((command) => [command.file, ...command.args])).toEqual([
      ['explorer.exe', `/select,"${file}"`],
      ['explorer.exe', `"${worktree}"`],
    ])
  })

  it('reveal is for the PC only: a paired device is refused', async () => {
    const remoteApp = await buildRemoteApp()
    openApps.push(remoteApp.app)
    const token = await pairDevice(remoteApp)
    const reply = await remoteApp.app.inject({
      method: 'POST',
      url: '/api/workspace/reveal',
      headers: devTunnelHeaders(token),
      payload: { path: 'C:\\x.txt' },
    })
    expect(reply.statusCode).toBe(403)
  })

  it('a paired device reaches the route', async () => {
    const remoteApp = await buildRemoteApp()
    openApps.push(remoteApp.app)
    const token = await pairDevice(remoteApp)
    const reply = await remoteApp.app.inject({
      url: '/api/workspace/tabs/MDP-1/files',
      headers: devTunnelHeaders(token),
    })
    expect(reply.statusCode).not.toBe(403)
  })
})

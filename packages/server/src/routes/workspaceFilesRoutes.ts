import { readFile, stat } from 'node:fs/promises'
import { dirname, win32 } from 'node:path'
import {
  isTicketKey,
  type AppError,
  type ChangeGroupView,
  type DiffView,
  type FileContentView,
  type FilesGroupView,
} from '@workmate/core'
import type { FastifyInstance, FastifyReply } from 'fastify'
import { isRecord } from '../jsonFile.js'
import { LOCAL_ONLY } from '../remote/remoteGate.js'
import type { FileGroup } from '../workspace/fileGroups.js'
import { bugSuffix, listChanges, readDiff } from '../workspace/gitChanges.js'
import {
  imageMimeType,
  isRepository,
  listDocs,
  listFiles,
  MAX_IMAGE_BYTES,
  PathOutsideError,
  readTicketFile,
  resolveInside,
} from '../workspace/ticketFiles.js'
import type { WorkspaceService } from '../workspace/workspaceService.js'

const GIT_FAILED: AppError = { code: 'gitFailed' }
const NOT_A_REPOSITORY: AppError = { code: 'notARepository' }
const PATH_OUTSIDE = { ok: false, error: { code: 'pathOutside' } } as const

interface FileQuery {
  readonly group?: string
  readonly path?: string
}

function worktreeGroupOf(
  groups: readonly FileGroup[],
  id: string | undefined,
): FileGroup | undefined {
  return groups.find((group) => group.id === id && group.kind === 'worktree')
}

// Local-only like the other workspace routes: none declares config.access.
export function registerWorkspaceFilesRoutes(
  app: FastifyInstance,
  workspace: WorkspaceService,
): void {
  const notFound = (response: FastifyReply, what: string): FastifyReply =>
    response.code(404).send({ error: `Unknown ${what}` })

  app.get<{ Params: { id: string } }>(
    '/api/workspace/tabs/:id/changes',
    async (request, response) => {
      const groups = await workspace.fileGroups(request.params.id)
      if (groups === null) {
        return notFound(response, 'tab')
      }
      const ticketKey = isTicketKey(request.params.id) ? request.params.id : null
      const views: ChangeGroupView[] = []
      for (const group of groups.filter((item) => item.kind === 'worktree')) {
        const set = await listChanges(group.root, ticketKey, workspace.localOnlyPaths())
        views.push(
          set === null
            ? {
                id: group.id,
                label: group.label,
                files: [],
                error: (await isRepository(group.root)) ? GIT_FAILED : NOT_A_REPOSITORY,
              }
            : { id: group.id, label: group.label + bugSuffix(set), files: set.files, error: null },
        )
      }
      return views
    },
  )

  app.get<{ Params: { id: string }; Querystring: FileQuery }>(
    '/api/workspace/tabs/:id/changes/diff',
    async (request, response): Promise<DiffView | FastifyReply> => {
      const groups = await workspace.fileGroups(request.params.id)
      if (groups === null) {
        return notFound(response, 'tab')
      }
      const group = worktreeGroupOf(groups, request.query.group)
      if (group === undefined) {
        return notFound(response, 'group')
      }
      const path = request.query.path
      try {
        await resolveInside(group.root, typeof path === 'string' ? path : '')
        const ticketKey = isTicketKey(request.params.id) ? request.params.id : null
        const set = await listChanges(group.root, ticketKey, workspace.localOnlyPaths())
        if (set === null) {
          return await response.code(500).send({ ok: false, error: GIT_FAILED })
        }
        const file = set.files.find((item) => item.path === path)
        if (file === undefined) {
          return await notFound(response, 'file')
        }
        return await readDiff(group.root, set, file)
      } catch (error: unknown) {
        if (error instanceof PathOutsideError) {
          return response.code(400).send(PATH_OUTSIDE)
        }
        throw error
      }
    },
  )

  app.get<{ Params: { id: string } }>(
    '/api/workspace/tabs/:id/files',
    async (request, response) => {
      const groups = await workspace.fileGroups(request.params.id)
      if (groups === null) {
        return notFound(response, 'tab')
      }
      return Promise.all(
        groups.map(async (group): Promise<FilesGroupView> => {
          const paths =
            group.kind === 'docs' ? await listDocs(group.root) : await listFiles(group.root)
          return paths === null
            ? { id: group.id, label: group.label, root: group.root, paths: [], error: GIT_FAILED }
            : { id: group.id, label: group.label, root: group.root, paths, error: null }
        }),
      )
    },
  )

  // The path of a file read: 404 for an unknown tab / group, 400 for an unsafe path.
  const resolveFile = async (
    id: string,
    query: FileQuery,
    response: FastifyReply,
  ): Promise<string | FastifyReply> => {
    const groups = await workspace.fileGroups(id)
    if (groups === null) {
      return notFound(response, 'tab')
    }
    const group = groups.find((item) => item.id === query.group)
    if (group === undefined) {
      return notFound(response, 'group')
    }
    try {
      return await resolveInside(group.root, typeof query.path === 'string' ? query.path : '')
    } catch (error: unknown) {
      if (error instanceof PathOutsideError) {
        return response.code(400).send(PATH_OUTSIDE)
      }
      throw error
    }
  }

  app.get<{ Params: { id: string }; Querystring: FileQuery }>(
    '/api/workspace/tabs/:id/files/content',
    async (request, response): Promise<FileContentView | FastifyReply> => {
      const full = await resolveFile(request.params.id, request.query, response)
      if (typeof full !== 'string') {
        return full
      }
      try {
        return await readTicketFile(full)
      } catch {
        return notFound(response, 'file')
      }
    },
  )

  app.get<{ Params: { id: string }; Querystring: FileQuery }>(
    '/api/workspace/tabs/:id/files/raw',
    async (request, response) => {
      const full = await resolveFile(request.params.id, request.query, response)
      if (typeof full !== 'string') {
        return full
      }
      const mimeType = imageMimeType(full)
      if (mimeType === null) {
        return response.code(400).send({ error: 'Only images are served raw' })
      }
      try {
        if ((await stat(full)).size > MAX_IMAGE_BYTES) {
          return await response.code(413).send({ error: 'Image is too large' })
        }
        const bytes = await readFile(full)
        // An svg may carry script: the CSP sandbox and nosniff keep it inert even when opened directly.
        return await response
          .header('content-type', mimeType)
          .header('x-content-type-options', 'nosniff')
          .header(
            'content-security-policy',
            "default-src 'none'; style-src 'unsafe-inline'; sandbox",
          )
          .header('cache-control', 'no-store')
          .send(bytes)
      } catch {
        return notFound(response, 'file')
      }
    },
  )

  app.post('/api/workspace/vscode', async (request, response) => {
    const body = request.body
    const tabId = isRecord(body) ? body['tabId'] : undefined
    const groupId = isRecord(body) ? body['group'] : undefined
    const path = isRecord(body) ? body['path'] : undefined
    const withProject = isRecord(body) && body['withProject'] === true
    if (typeof tabId !== 'string') {
      return response
        .code(400)
        .send({ error: 'Body must be { tabId, group?, path?, withProject? }' })
    }
    const groups = await workspace.fileGroups(tabId)
    if (groups === null) {
      return notFound(response, 'tab')
    }
    const group =
      typeof groupId === 'string'
        ? groups.find((item) => item.id === groupId)
        : groups.find((item) => item.kind === 'worktree')
    if (group === undefined) {
      return notFound(response, 'group')
    }
    try {
      const file = typeof path === 'string' ? await resolveInside(group.root, path) : null
      if (!withProject) {
        return { ok: await workspace.openEditor([file ?? group.root]) }
      }
      // A docs file goes with the worktree, not with the docs folder. A deleted file has nothing to open.
      const project =
        group.kind === 'worktree' ? group : groups.find((item) => item.kind === 'worktree')
      const shown = file !== null && (await isKind(file, 'file')) ? [file] : []
      return { ok: await workspace.openEditor([(project ?? group).root, ...shown]) }
    } catch (error: unknown) {
      if (error instanceof PathOutsideError) {
        return response.code(400).send(PATH_OUTSIDE)
      }
      throw error
    }
  })

  // A file or folder of a tab's Files / Changes tree, from its right-click menu. PC only, as reveal below.
  app.post('/api/workspace/reveal-file', LOCAL_ONLY, async (request, response) => {
    const body = request.body
    const tabId = isRecord(body) ? body['tabId'] : undefined
    const groupId = isRecord(body) ? body['group'] : undefined
    const path = isRecord(body) ? body['path'] : undefined
    if (typeof tabId !== 'string' || typeof groupId !== 'string' || typeof path !== 'string') {
      return response.code(400).send({ error: 'Body must be { tabId, group, path }' })
    }
    const group = (await workspace.fileGroups(tabId))?.find((item) => item.id === groupId)
    if (group === undefined) {
      return notFound(response, 'group')
    }
    try {
      const target = path === '' ? group.root : await resolveInside(group.root, path)
      if (await isKind(target, 'file')) {
        return { ok: await workspace.revealInExplorer(target, true) }
      }
      // A file deleted in Changes: its folder, or the worktree once that is gone too.
      const folder = (await isKind(target, 'folder')) ? target : dirname(target)
      const shown = (await isKind(folder, 'folder')) ? folder : group.root
      return { ok: await workspace.revealInExplorer(shown, false) }
    } catch (error: unknown) {
      if (error instanceof PathOutsideError) {
        return response.code(400).send(PATH_OUTSIDE)
      }
      throw error
    }
  })

  // The full path of a tree file for the right-click menu's Copy path: the client knows only paths inside a group.
  app.post('/api/workspace/file-path', async (request, response) => {
    const body = request.body
    const tabId = isRecord(body) ? body['tabId'] : undefined
    const groupId = isRecord(body) ? body['group'] : undefined
    const path = isRecord(body) ? body['path'] : undefined
    if (typeof tabId !== 'string' || typeof groupId !== 'string' || typeof path !== 'string') {
      return response.code(400).send({ error: 'Body must be { tabId, group, path }' })
    }
    const group = (await workspace.fileGroups(tabId))?.find((item) => item.id === groupId)
    if (group === undefined) {
      return notFound(response, 'group')
    }
    try {
      return { path: path === '' ? group.root : await resolveInside(group.root, path) }
    } catch (error: unknown) {
      if (error instanceof PathOutsideError) {
        return response.code(400).send(PATH_OUTSIDE)
      }
      throw error
    }
  })

  // A full path the chat shows, anywhere on the PC: Explorer selects the file, or opens its folder once the
  // file is gone. PC only: the window opens on the PC's screen.
  app.post('/api/workspace/reveal', LOCAL_ONLY, async (request, response) => {
    const body = request.body
    const path = isRecord(body) ? body['path'] : undefined
    if (typeof path !== 'string' || !win32.isAbsolute(path) || path.includes('"')) {
      return response.code(400).send({ error: 'Body must be { path } with an absolute path' })
    }
    // "C:\dir\" reads as the folder itself, not a file named "" in it.
    const target = win32.normalize(path).replace(/(?<!^[a-z]:)\\+$/i, '')
    const isFile = await isKind(target, 'file')
    if (!isFile && (await isKind(target, 'folder'))) {
      return { ok: await workspace.revealInExplorer(target, false) }
    }
    if (!isFile && !(await isKind(win32.dirname(target), 'folder'))) {
      return { ok: false }
    }
    return { ok: await workspace.revealInExplorer(isFile ? target : win32.dirname(target), isFile) }
  })
}

async function isKind(path: string, kind: 'file' | 'folder'): Promise<boolean> {
  try {
    const info = await stat(path)
    return kind === 'file' ? info.isFile() : info.isDirectory()
  } catch {
    return false
  }
}

import { isAbsolute } from 'node:path'
import type { OpenOutcome, StartOutcome } from '@workday/core'
import type { FastifyInstance, FastifyReply } from 'fastify'
import { isRecord } from '../jsonFile.js'
import { isDirectory } from '../workspace/agentSession.js'
import { listFolders } from '../workspace/folderBrowser.js'
import type { WorkspaceOutcome, WorkspaceService } from '../workspace/workspaceService.js'

const SESSION_NOT_FOUND = { ok: false, error: { code: 'sessionNotFound' } } as const

// undefined = invalid; null = the dev repo.
function parseFolder(body: unknown): string | null | undefined {
  if (!isRecord(body)) {
    return undefined
  }
  const folder = body['folder']
  if (folder === null) {
    return null
  }
  return typeof folder === 'string' && isAbsolute(folder) && isDirectory(folder)
    ? folder
    : undefined
}

// All local-only: none declares config.access, so the remote gate answers 403 to a paired device.
export function registerWorkspaceRoutes(app: FastifyInstance, workspace: WorkspaceService): void {
  const reply = (outcome: WorkspaceOutcome, response: FastifyReply): unknown => {
    if (outcome === 'notFound') {
      return response.code(404).send(SESSION_NOT_FOUND)
    }
    if (outcome === 'mainSession') {
      return response.code(409).send({ error: 'The main session closes with its tab' })
    }
    return workspace.view()
  }

  app.get('/api/workspace', () => workspace.view())

  // The folder picker's one level; no path = the home folder, an empty path = the drives.
  app.get<{ Querystring: { path?: string } }>('/api/workspace/folders', (request, response) => {
    const { path } = request.query
    if (path !== undefined && path !== '' && !(isAbsolute(path) && isDirectory(path))) {
      return response.code(400).send({ error: 'path must be an absolute folder path' })
    }
    return listFolders(path ?? null)
  })

  app.post('/api/workspace/terminals', async (request, response) => {
    const folder = parseFolder(request.body)
    if (folder === undefined) {
      return response
        .code(400)
        .send({ error: 'Body must be { folder: absolute folder path | null }' })
    }
    await workspace.addTerminal(folder)
    return workspace.view()
  })

  // The folder may be gone from disk by now, so only its shape is checked.
  app.delete('/api/workspace/recent-folders', async (request, response) => {
    const folder = isRecord(request.body) ? request.body['folder'] : undefined
    if (typeof folder !== 'string' || folder === '') {
      return response.code(400).send({ error: 'Body must be { folder: string }' })
    }
    await workspace.forgetRecentFolder(folder)
    return workspace.view()
  })

  // Undo of a forget: the folder goes back at its old place. Its shape only, like the forget.
  app.post('/api/workspace/recent-folders', async (request, response) => {
    const body = isRecord(request.body) ? request.body : {}
    const { folder, index } = body
    if (
      typeof folder !== 'string' ||
      !isAbsolute(folder) ||
      typeof index !== 'number' ||
      !Number.isInteger(index) ||
      index < 0
    ) {
      return response
        .code(400)
        .send({ error: 'Body must be { folder: absolute path, index: number }' })
    }
    await workspace.rememberRecentFolder(folder, index)
    return workspace.view()
  })

  // A refusal is a 200 with ok: false, like the other outcomes; only a malformed key is a 400.
  const outcomeReply = (outcome: StartOutcome | OpenOutcome, response: FastifyReply): unknown =>
    !outcome.ok && 'error' in outcome && outcome.error.code === 'invalidKey'
      ? response.code(400).send(outcome)
      : outcome

  app.post<{ Params: { key: string } }>('/api/workspace/start/:key', async (request, response) =>
    outcomeReply(await workspace.start(request.params.key), response),
  )

  app.post<{ Params: { key: string } }>('/api/workspace/open/:key', async (request, response) => {
    const recreate = isRecord(request.body) && request.body['recreate'] === true
    return outcomeReply(await workspace.open(request.params.key, recreate), response)
  })

  app.delete<{ Params: { id: string } }>('/api/workspace/tabs/:id', async (request, response) =>
    reply(await workspace.closeTab(request.params.id), response),
  )

  app.put<{ Params: { id: string } }>(
    '/api/workspace/tabs/:id/position',
    async (request, response) => {
      const index = isRecord(request.body) ? request.body['index'] : undefined
      if (typeof index !== 'number' || !Number.isInteger(index) || index < 0) {
        return response.code(400).send({ error: 'Body must be { index: whole number >= 0 }' })
      }
      return reply(await workspace.moveTab(request.params.id, index), response)
    },
  )

  app.post<{ Params: { id: string } }>(
    '/api/workspace/tabs/:id/sessions',
    async (request, response) => reply(await workspace.addSession(request.params.id), response),
  )

  app.delete<{ Params: { name: string } }>(
    '/api/workspace/sessions/:name',
    async (request, response) => reply(await workspace.closeSession(request.params.name), response),
  )

  app.post<{ Params: { name: string } }>(
    '/api/workspace/sessions/:name/seen',
    (request, response) => {
      if (!workspace.hasSession(request.params.name)) {
        return response.code(404).send(SESSION_NOT_FOUND)
      }
      workspace.seen(request.params.name)
      return workspace.view()
    },
  )
}

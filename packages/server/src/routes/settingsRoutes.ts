import type { FastifyInstance } from 'fastify'
import {
  parseAdoCheckRequest,
  parseHrmCheckRequest,
  parseJiraCheckRequest,
  parseSettingsUpdate,
} from '../settings/parseSettings.js'
import { LOCAL_ONLY } from '../remote/remoteGate.js'
import type { SettingsService } from '../settings/settingsService.js'

const TOKEN_REQUIRED = {
  error: 'jiraApiToken is required for a Jira base URL without a saved token',
}
const SECRET_REQUIRED = {
  error: 'jiraApiToken, hrmApiKey or adoPat is required for a host without a saved one',
}
const ADO_PAT_REQUIRED = {
  error: 'adoPat is required for an organization without a saved PAT',
}
const HRM_KEY_REQUIRED = {
  error: 'hrmApiKey is required for an MCP URL without a saved key',
}

// What a paired phone may change from its own Settings: looks and notices. Tokens, integrations, remote access
// and the workspace (whose start command the PC runs) stay on the PC.
const PERSONAL_KEYS: ReadonlySet<string> = new Set([
  'theme',
  'language',
  'season',
  'seasonEffects',
  'seasonCursor',
  'notices',
  'noticeRouting',
  'holidays',
])

export function registerSettingsRoutes(app: FastifyInstance, settings: SettingsService): void {
  // Every paired device reads the settings (theme, language, time zone); saved secrets are never in the view.
  app.get('/api/settings', () => settings.view())

  app.put('/api/settings', async (request, reply) => {
    const update = parseSettingsUpdate(request.body, settings.port)
    if (update === null) {
      return reply.code(400).send({ error: 'Invalid settings' })
    }
    if (request.isRemote && Object.keys(update).some((key) => !PERSONAL_KEYS.has(key))) {
      return reply.code(403).send({ ok: false, error: { code: 'localOnly' } })
    }
    const outcome = await settings.update(update)
    if (!outcome.ok) {
      return reply.code(400).send(SECRET_REQUIRED)
    }
    return outcome.view
  })

  app.post('/api/settings/jira/check', LOCAL_ONLY, async (request, reply) => {
    const checkRequest = parseJiraCheckRequest(request.body)
    if (checkRequest === null) {
      return reply.code(400).send({ error: 'Body must be { baseUrl, email, jiraApiToken? }' })
    }
    const result = await settings.checkJira(checkRequest)
    if (result === 'tokenRequired') {
      return reply.code(400).send(TOKEN_REQUIRED)
    }
    return result
  })

  app.post('/api/settings/hrm/check', LOCAL_ONLY, async (request, reply) => {
    const checkRequest = parseHrmCheckRequest(request.body)
    if (checkRequest === null) {
      return reply.code(400).send({ error: 'Body must be { mcpUrl, hrmApiKey? }' })
    }
    const result = await settings.checkHrm(checkRequest)
    if (result === 'tokenRequired') {
      return reply.code(400).send(HRM_KEY_REQUIRED)
    }
    return result
  })

  app.post('/api/settings/ado/check', LOCAL_ONLY, async (request, reply) => {
    const checkRequest = parseAdoCheckRequest(request.body)
    if (checkRequest === null) {
      return reply.code(400).send({ error: 'Body must be { organization, project, adoPat? }' })
    }
    const result = await settings.checkAdo(checkRequest)
    if (result === 'tokenRequired') {
      return reply.code(400).send(ADO_PAT_REQUIRED)
    }
    return result
  })

  app.post('/api/settings/tsc/session', LOCAL_ONLY, () => settings.checkTscSession())

  app.post('/api/settings/tsc/sign-in', LOCAL_ONLY, () => settings.signInTsc())
}

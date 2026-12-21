import type { FastifyInstance } from 'fastify'
import type { AutopilotService } from '../autopilot/autopilotService.js'

const POSITIVE_INTEGER = /^[1-9]\d*$/

// A paired phone may approve or skip too: that is the point of asking there.
export function registerAutopilotRoutes(app: FastifyInstance, autopilot: AutopilotService): void {
  app.get('/api/autopilot', () => autopilot.view())

  app.post<{ Params: { id: string; choice: string } }>(
    '/api/autopilot/requests/:id/:choice',
    async (request, reply) => {
      const { id, choice } = request.params
      if (!POSITIVE_INTEGER.test(id) || !Number.isSafeInteger(Number(id))) {
        return reply.code(400).send({ error: 'The id must be a positive integer' })
      }
      if (choice !== 'approve' && choice !== 'skip') {
        return reply.code(404).send({ error: 'Unknown choice' })
      }
      const found =
        choice === 'approve'
          ? await autopilot.approve(Number(id))
          : await autopilot.skip(Number(id))
      return found ? autopilot.view() : reply.code(404).send({ error: 'No such request' })
    },
  )
}

import type { FastifyInstance } from 'fastify'

const SERVER_ERROR = { ok: false, error: { code: 'serverError' } } as const

// Fastify runs without a logger, so a route that threw left no trace of why. A 5xx is logged by route
// pattern (never the URL or body, which can carry tokens) and answered without its message or stack.
export function registerErrorHandler(
  app: FastifyInstance,
  log: (message: string, error: unknown) => void,
): void {
  app.setErrorHandler(async (error, request, reply) => {
    const status =
      error instanceof Error && 'statusCode' in error && typeof error.statusCode === 'number'
        ? error.statusCode
        : 500
    if (status < 500) {
      return reply.code(status).send(error)
    }
    log(`${request.method} ${request.routeOptions.url ?? '(no route)'} failed`, error)
    return reply.code(500).send(SERVER_ERROR)
  })
}

import { TeamsBusy, TeamsSignedOut } from '@workmate/core'
import type { TeamsSession, TeamsSignInResult, TeamsSniffer } from './teamsSession.js'
import type { TeamsSessionStore } from './teamsSessionStore.js'

const REQUEST_TIMEOUT_MILLISECONDS = 20_000
const EXPIRY_MARGIN_MILLISECONDS = 2 * 60_000
const ORIGIN = 'https://teams.cloud.microsoft'

// A non-2xx answer. Never carries the body: it may hold message content.
export class TeamsHttpError extends Error {
  constructor(readonly status: number) {
    super(`Teams answered ${String(status)}`)
  }
}

// fetch gave no response (network error or timeout); the request may or may not have arrived.
export class TeamsNoResponse extends Error {}

export interface TeamsRequest {
  readonly method: 'GET' | 'POST' | 'PUT' | 'DELETE'
  readonly url: string
  readonly token: 'chat' | 'aggregator' | 'sharepoint'
  readonly json?: unknown
  readonly bytes?: Uint8Array // a binary body (an upload), sent as application/octet-stream
  readonly asBrowser?: boolean // the object store wants the browser's own headers
}

export interface SendOptions {
  readonly timeoutMilliseconds?: number
  readonly followRedirects?: boolean
}

// The cached Teams session and the one place that sends requests: Bearer tokens, a timeout, one re-sniff on a 401.
export class TeamsHttp {
  private cached: TeamsSession | null = null
  private pending: Promise<TeamsSession> | null = null

  constructor(
    private readonly sniffer: TeamsSniffer,
    private readonly fetchFunction: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
    private readonly store: TeamsSessionStore | null = null,
  ) {
    // A session saved before a restart spares the browser; session() re-sniffs anyway once it is near expiry.
    this.cached = store?.load() ?? null
  }

  invalidate(): void {
    this.cached = null
    this.store?.clear()
  }

  session(): Promise<TeamsSession> {
    const cached = this.cached
    if (cached !== null && this.now() < cached.expiresAt - EXPIRY_MARGIN_MILLISECONDS) {
      return Promise.resolve(cached)
    }
    // One sniff at a time: concurrent callers share it.
    this.pending ??= this.sniff().finally(() => {
      this.pending = null
    })
    return this.pending
  }

  async signIn(): Promise<void> {
    let result: TeamsSignInResult
    try {
      result = await this.sniffer.signIn()
    } finally {
      this.invalidate()
    }
    if (result.kind === 'busy') {
      throw new TeamsBusy('Teams sign-in or read already running')
    }
    if (result.kind === 'failed') {
      throw new Error(result.detail)
    }
  }

  // A 401 means Teams did not act on the request, so re-sending a write once cannot duplicate it.
  async send(
    build: (session: TeamsSession) => TeamsRequest,
    options: SendOptions = {},
  ): Promise<Response> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const session = await this.session()
      const request = build(session)
      let response: Response
      try {
        response = await this.fetchFunction(request.url, {
          method: request.method,
          headers: headersFor(request, session),
          body: request.bytes ?? (request.json === undefined ? null : JSON.stringify(request.json)),
          redirect: options.followRedirects === false ? 'manual' : 'follow',
          signal: AbortSignal.timeout(options.timeoutMilliseconds ?? REQUEST_TIMEOUT_MILLISECONDS),
        })
      } catch (error: unknown) {
        throw new TeamsNoResponse('Teams gave no response', { cause: error })
      }
      if (response.status !== 401) {
        return response
      }
      await response.body?.cancel().catch(() => undefined)
      this.invalidate()
    }
    throw new TeamsSignedOut('Teams is signed out')
  }

  private async sniff(): Promise<TeamsSession> {
    const result = await this.sniffer.sniff()
    switch (result.kind) {
      case 'session':
        this.cached = result.session
        this.store?.save(result.session)
        return result.session
      case 'signedOut':
        throw new TeamsSignedOut('Teams is signed out')
      case 'busy':
        throw new TeamsBusy('Teams sign-in or read already running')
      case 'failed':
        throw new Error(result.detail)
    }
  }
}

function tokenOf(kind: TeamsRequest['token'], session: TeamsSession): string {
  if (kind === 'chat') {
    return session.chatToken
  }
  if (kind === 'aggregator') {
    return session.aggregatorToken
  }
  if (session.sharePointToken === null) {
    throw new Error('Teams gave no token for files; try again in a minute')
  }
  return session.sharePointToken
}

function headersFor(request: TeamsRequest, session: TeamsSession): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${tokenOf(request.token, session)}`,
  }
  if (request.json !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (request.bytes !== undefined) {
    headers['Content-Type'] = 'application/octet-stream'
  }
  if (request.asBrowser === true) {
    headers['User-Agent'] = session.userAgent
    headers['x-ms-client-type'] = 'web'
    if (session.clientVersion !== null) {
      headers['x-ms-client-version'] = session.clientVersion
    }
    headers['Origin'] = ORIGIN
    headers['Referer'] = `${ORIGIN}/`
  }
  return headers
}

import type { IncomingHttpHeaders } from 'node:http'
import { isInRanges, type AppError, type RemoteVia } from '@workday/core'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { StoredDevice } from './deviceStore.js'
import type { RemoteService } from './remoteService.js'

// The VPN listener's identity: its own Host, Origin and TLS pair.
export interface VpnSurface {
  readonly host: string // "10.20.30.40:8443", the only Host header this instance accepts
  readonly origin: string // "https://10.20.30.40:8443"
  readonly tls: { readonly key: string; readonly cert: string }
}

// 'unpaired': a route an unpaired device may call (pairing). 'local': only the PC, never a paired phone: what
// reads or changes secrets or who may get in (backup, tokens, pairing, devices). Every other route needs a
// paired device.
export type RouteAccess = { readonly area: 'unpaired' } | { readonly area: 'local' }

export const LOCAL_ONLY = { config: { access: { area: 'local' } } } as const

declare module 'fastify' {
  interface FastifyContextConfig {
    access?: RouteAccess
  }
  interface FastifyRequest {
    remoteDevice: StoredDevice | null // set by the gate; null for a local request
    isRemote: boolean
    accessEmail: string | null // the Cloudflare Access identity of a remote request
    remoteOrigin: string | null // the Origin a remote request must carry; null for a local one
    remoteIp: string | null // cf-connecting-ip through the tunnel, the socket address on the VPN
    remoteVia: RemoteVia | null // which surface a remote request came through
  }
}

export const DEVICE_COOKIE = 'wd_device'
const ACCESS_COOKIE = 'CF_Authorization'
const ACCESS_HEADER = 'cf-access-jwt-assertion'
const TUNNEL_HEADERS: readonly string[] = ['cf-ray', 'cf-connecting-ip', ACCESS_HEADER]
const READ_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD'])
const DEVICE_COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60

export function headerText(headers: IncomingHttpHeaders, name: string): string | null {
  const value = headers[name]
  const text = Array.isArray(value) ? value[0] : value
  return text === undefined || text === '' ? null : text
}

export type RequestKind = 'local' | 'cloudflare' | 'devTunnel' | 'proxied'

// 'proxied' is a forwarded request that matches no known tunnel (a Dev Tunnel in its default mode rewrites
// Host to localhost but still sends x-forwarded-*); the gate refuses it.
export function classifyRequest(
  headers: IncomingHttpHeaders,
  hosts: { readonly cloudflare: string | null; readonly devTunnel: string | null },
): RequestKind {
  const host = (headers.host ?? '').toLowerCase().replace(/:\d+$/, '')
  if (
    TUNNEL_HEADERS.some((name) => headers[name] !== undefined) ||
    (hosts.cloudflare !== null && host === hosts.cloudflare)
  ) {
    return 'cloudflare'
  }
  if (hosts.devTunnel !== null && host === hosts.devTunnel) {
    return 'devTunnel'
  }
  if (headers['x-forwarded-for'] !== undefined || headers['x-forwarded-host'] !== undefined) {
    return 'proxied'
  }
  return 'local'
}

export function readCookie(headers: IncomingHttpHeaders, name: string): string | null {
  for (const pair of (headers.cookie ?? '').split(';')) {
    const separator = pair.indexOf('=')
    if (separator > 0 && pair.slice(0, separator).trim() === name) {
      const value = pair.slice(separator + 1).trim()
      return value === '' ? null : value
    }
  }
  return null
}

export function deviceCookie(token: string): string {
  return `${DEVICE_COOKIE}=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${String(DEVICE_COOKIE_MAX_AGE_SECONDS)}`
}

function deny(reply: FastifyReply, status: number, code: AppError['code']): FastifyReply {
  return reply.code(status).send({ ok: false, error: { code } })
}

// The matched route pattern counts too, so an encoded path (/%61pi/...) cannot pass as a static file.
function isApiRequest(request: FastifyRequest): boolean {
  const routeUrl = request.routeOptions.url ?? ''
  return routeUrl.startsWith('/api') || request.url.startsWith('/api')
}

// The part both surfaces share: device and Origin.
function checkDevice(
  request: FastifyRequest,
  reply: FastifyReply,
  remote: RemoteService,
  origin: string,
): FastifyReply | undefined {
  if (!isApiRequest(request)) {
    return undefined
  }
  const token = readCookie(request.headers, DEVICE_COOKIE)
  const device = token === null ? null : remote.findDevice(token)
  request.remoteDevice = device
  // Before the unpaired exit, so a page on another site cannot submit a pairing either.
  if (!READ_METHODS.has(request.method) && headerText(request.headers, 'origin') !== origin) {
    return deny(reply, 403, 'forbidden')
  }
  const { access } = request.routeOptions.config
  if (access?.area === 'unpaired') {
    return undefined
  }
  if (device === null) {
    return deny(reply, 401, 'notPaired')
  }
  if (access?.area === 'local') {
    return deny(reply, 403, 'localOnly')
  }
  remote.markSeen(device, request.remoteVia)
  return undefined
}

async function checkTunnel(
  request: FastifyRequest,
  reply: FastifyReply,
  remote: RemoteService,
): Promise<FastifyReply | undefined> {
  const config = remote.config
  if (config === null || !config.enabled) {
    return deny(reply, 403, 'remoteDisabled')
  }
  request.remoteOrigin = `https://${config.publicHost}`
  request.remoteIp = headerText(request.headers, 'cf-connecting-ip')
  request.remoteVia = 'cloudflare'
  const jwt =
    headerText(request.headers, ACCESS_HEADER) ?? readCookie(request.headers, ACCESS_COOKIE)
  const identity = jwt === null ? null : await remote.verifyAccess(jwt)
  if (identity === null) {
    return deny(reply, 403, 'accessRequired')
  }
  request.accessEmail = identity.email
  return checkDevice(request, reply, remote, request.remoteOrigin)
}

// Dev Tunnels signs the user in before the request arrives, so there is no Access JWT step.
function checkDevTunnel(
  request: FastifyRequest,
  reply: FastifyReply,
  remote: RemoteService,
): FastifyReply | undefined {
  const config = remote.devTunnelConfig
  if (config === null || !config.enabled) {
    return deny(reply, 403, 'remoteDisabled')
  }
  request.remoteOrigin = `https://${config.publicHost}`
  request.remoteIp = headerText(request.headers, 'x-forwarded-for')?.split(',')[0]?.trim() ?? null
  request.remoteVia = 'devTunnel'
  return checkDevice(request, reply, remote, request.remoteOrigin)
}

// A socket address may arrive IPv4-mapped (::ffff:10.0.0.5).
function socketAddress(request: FastifyRequest): string {
  return request.socket.remoteAddress?.replace(/^::ffff:/i, '') ?? ''
}

// The ranges are read per request, so editing them needs no listener rebuild.
function checkVpn(
  request: FastifyRequest,
  reply: FastifyReply,
  remote: RemoteService,
  vpn: VpnSurface,
): FastifyReply | undefined {
  const config = remote.vpnConfig
  if (config === null || !config.enabled) {
    return deny(reply, 403, 'remoteDisabled')
  }
  const address = socketAddress(request)
  if (!isInRanges(address, config.allowedRanges)) {
    return deny(reply, 403, 'forbidden')
  }
  request.remoteOrigin = vpn.origin
  request.remoteIp = address
  request.remoteVia = 'vpn'
  return checkDevice(request, reply, remote, vpn.origin)
}

// Register after the Host check: every remote request needs Access, a paired device.
export function registerRemoteGate(
  app: FastifyInstance,
  remote: RemoteService,
  surface: VpnSurface | null,
): void {
  app.decorateRequest('remoteDevice', null)
  app.decorateRequest('isRemote', false)
  app.decorateRequest('accessEmail', null)
  app.decorateRequest('remoteOrigin', null)
  app.decorateRequest('remoteIp', null)
  app.decorateRequest('remoteVia', null)

  app.addHook('onRequest', async (request, reply) => {
    if (surface !== null) {
      request.isRemote = true
      return checkVpn(request, reply, remote, surface)
    }
    const kind = classifyRequest(request.headers, {
      cloudflare: remote.config?.publicHost ?? null,
      devTunnel: remote.devTunnelConfig?.publicHost ?? null,
    })
    if (kind === 'local') {
      return undefined
    }
    request.isRemote = true
    if (kind === 'proxied') {
      return deny(reply, 403, 'forbidden')
    }
    return kind === 'devTunnel'
      ? checkDevTunnel(request, reply, remote)
      : checkTunnel(request, reply, remote)
  })

  // Records the route pattern only: never the real URL or the body.
  app.addHook('onResponse', async (request, reply) => {
    const device = request.remoteDevice
    if (!request.isRemote || device === null || READ_METHODS.has(request.method)) {
      return
    }
    remote.record({
      deviceId: device.id,
      deviceName: device.name,
      method: request.method,
      route: request.routeOptions.url ?? '(no route)',
      status: reply.statusCode,
    })
  })
}

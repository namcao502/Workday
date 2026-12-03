import type { DevTunnelConfig, RemoteConfig, VpnConfig, WorkdayConfig } from '@workday/core'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect } from 'vitest'
import type { DevTunnelCli } from '../remote/devTunnelCli.js'
import type { FirewallResult } from '../remote/firewall.js'
import type { VpnSurface } from '../remote/remoteGate.js'
import { DEFAULT_WORKSPACE, saveConfig } from '../config.js'
import {
  buildTestApp,
  LOOPBACK_HEADERS,
  newDataDir,
  TEST_PORT,
  VALID_ACCESS_JWT,
  type TestApp,
} from './testApp.js'

export const PUBLIC_HOST = 'workday.example.com'
export const PUBLIC_ORIGIN = `https://${PUBLIC_HOST}`

export const ENABLED_REMOTE: RemoteConfig = {
  enabled: true,
  publicHost: PUBLIC_HOST,
  accessTeamDomain: 'team.cloudflareaccess.com',
  accessAud: 'aud-123',
  cloudflaredPath: null,
}

export const DEV_TUNNEL_HOST = 'abc123x-4870.asse.devtunnels.ms'
export const DEV_TUNNEL_ORIGIN = `https://${DEV_TUNNEL_HOST}`

export const ENABLED_DEV_TUNNEL: DevTunnelConfig = {
  enabled: true,
  tunnelId: 'abc123x.asse',
  publicHost: DEV_TUNNEL_HOST,
  cliPath: null,
}

// What a Dev Tunnel in unchanged-header mode forwards: its own Host and Origin plus x-forwarded-*.
export function devTunnelHeaders(deviceToken?: string): Record<string, string> {
  return {
    host: DEV_TUNNEL_HOST,
    origin: DEV_TUNNEL_ORIGIN,
    'x-forwarded-for': '203.0.113.9, 10.0.0.1',
    'x-forwarded-host': DEV_TUNNEL_HOST,
    'x-forwarded-proto': 'https',
    ...(deviceToken === undefined ? {} : { cookie: `wd_device=${deviceToken}` }),
  }
}

// What the tunnel forwards: the public Host, a Cloudflare ray id and a valid Access JWT.
export function remoteHeaders(deviceToken?: string): Record<string, string> {
  return {
    host: PUBLIC_HOST,
    'cf-ray': 'ray-1',
    'cf-connecting-ip': '203.0.113.7',
    'cf-access-jwt-assertion': VALID_ACCESS_JWT,
    origin: PUBLIC_ORIGIN,
    ...(deviceToken === undefined ? {} : { cookie: `wd_device=${deviceToken}` }),
  }
}

export async function buildRemoteApp(
  remote: RemoteConfig | null = ENABLED_REMOTE,
  options: {
    clientDist?: string
    vpn?: VpnConfig
    devTunnel?: DevTunnelConfig
    surface?: VpnSurface
    openFirewall?: (command: string) => Promise<FirewallResult>
    devTunnelCli?: (path: string) => DevTunnelCli
    devices?: readonly unknown[] // seeds devices.json, e.g. a record from before a field existed
  } = {},
): Promise<TestApp> {
  const dataDir = newDataDir()
  const config: WorkdayConfig = {
    host: '127.0.0.1',
    port: TEST_PORT,
    timeZone: 'Asia/Ho_Chi_Minh',
    pollMinutes: 5,
    workspace: DEFAULT_WORKSPACE,
    azureDevOps: null,
    teams: { watchedChannels: [], postLeadName: null, postGreeting: null, dbReviewChannel: null },
    notices: {},
    noticeRouting: { phoneOnlyWhenAway: true, idleMinutes: 5, fallbackMinutes: 5 },
    holidays: [],
    knowledgeScan: null,
    theme: 'dark',
    season: 'auto',
    seasonEffects: 'auto',
    seasonCursor: true,
    language: 'en',
    jira: null,
    remote,
    vpn: options.vpn ?? null,
    devTunnel: options.devTunnel ?? null,
    timesheet: { logTime: '18:00', hrm: null, tsc: null },
  }
  await saveConfig(dataDir, config)
  if (options.devices !== undefined) {
    writeFileSync(join(dataDir, 'devices.json'), JSON.stringify(options.devices))
  }
  return buildTestApp({
    dataDir,
    ...(options.clientDist === undefined ? {} : { clientDist: options.clientDist }),
    ...(options.surface === undefined ? {} : { vpn: options.surface }),
    ...(options.openFirewall === undefined ? {} : { openFirewall: options.openFirewall }),
    ...(options.devTunnelCli === undefined ? {} : { devTunnelCli: options.devTunnelCli }),
  })
}

// Pairs a phone the way a user does; returns the device token from the Set-Cookie header.
export async function pairDevice(testApp: TestApp, name = 'iPhone'): Promise<string> {
  const { app } = testApp
  const opened = await app.inject({
    method: 'POST',
    url: '/api/remote/pairing',
    headers: LOOPBACK_HEADERS,
  })
  const { code } = opened.json<{ code: string }>()
  const submitted = await app.inject({
    method: 'POST',
    url: '/api/pair',
    headers: remoteHeaders(),
    payload: { code, name },
  })
  const { requestId } = submitted.json<{ requestId: string }>()
  await app.inject({
    method: 'POST',
    url: '/api/remote/pairing/approve',
    headers: LOOPBACK_HEADERS,
  })
  const status = await app.inject({
    url: `/api/pair/status?id=${requestId}`,
    headers: remoteHeaders(),
  })
  const cookie = String(status.headers['set-cookie'])
  const token = /^wd_device=([^;]+);/.exec(cookie)?.[1]
  expect(token).toBeDefined()
  return token ?? ''
}

import type { RemoteStatusView } from '@workmate/core'
import { isRecord } from '../json.js'
import { ApiError, isPlainCode, send, type PlainCode } from './client.js'

export interface DeviceChanges {
  readonly name?: string
  readonly pushEnabled?: boolean
}

function isRemoteStatus(value: unknown): value is RemoteStatusView {
  return isRecord(value) && Array.isArray(value['devices']) && isRecord(value['pairing'])
}

async function statusCall(
  method: string,
  path: string,
  payload?: unknown,
): Promise<RemoteStatusView> {
  const raw = await send(method, path, payload)
  if (!raw.ok || !isRemoteStatus(raw.body)) {
    throw new ApiError(raw.status, path, errorCodeOf(raw.body))
  }
  return raw.body
}

function errorCodeOf(body: unknown): PlainCode | null {
  const error = isRecord(body) ? body['error'] : undefined
  const code = isRecord(error) ? error['code'] : undefined
  return isPlainCode(code) ? code : null
}

export interface CreatedDevTunnel {
  readonly tunnelId: string
  readonly publicHost: string
}

// Starts the device-code sign-in; the code reaches the page through the status.
export function startDevTunnelLogin(): Promise<RemoteStatusView> {
  return statusCall('POST', '/api/remote/devtunnel/login')
}

export function refreshDevTunnel(): Promise<RemoteStatusView> {
  return statusCall('POST', '/api/remote/devtunnel/refresh')
}

// Nothing is saved server side; the caller saves the result through the settings.
export async function createDevTunnel(): Promise<CreatedDevTunnel> {
  const path = '/api/remote/devtunnel/create'
  const raw = await send('POST', path)
  const body = raw.body
  if (
    !raw.ok ||
    !isRecord(body) ||
    typeof body['tunnelId'] !== 'string' ||
    typeof body['publicHost'] !== 'string'
  ) {
    throw new ApiError(raw.status, path, errorCodeOf(raw.body))
  }
  return { tunnelId: body['tunnelId'], publicHost: body['publicHost'] }
}

export function getRemote(): Promise<RemoteStatusView> {
  return statusCall('GET', '/api/remote')
}

// Opens the pairing window; the new code reaches the page through the status refetch.
export async function openPairing(): Promise<void> {
  const raw = await send('POST', '/api/remote/pairing')
  if (!raw.ok) {
    throw new ApiError(raw.status, '/api/remote/pairing')
  }
}

// Throws ApiError 409 when no request is waiting any more.
export function decidePairing(decision: 'approve' | 'reject'): Promise<RemoteStatusView> {
  return statusCall('POST', `/api/remote/pairing/${decision}`)
}

export function updateDevice(id: string, changes: DeviceChanges): Promise<RemoteStatusView> {
  return statusCall('PUT', `/api/remote/devices/${encodeURIComponent(id)}`, changes)
}

export function revokeDevice(id: string): Promise<RemoteStatusView> {
  return statusCall('DELETE', `/api/remote/devices/${encodeURIComponent(id)}`)
}

export async function sendDeviceTestPush(id: string): Promise<boolean> {
  const raw = await send('POST', `/api/remote/devices/${encodeURIComponent(id)}/test-push`)
  return raw.ok && isRecord(raw.body) && raw.body['ok'] === true
}

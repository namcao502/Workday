import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import type { AutopilotView } from '@workmate/core'
import { isRecord } from '../json.js'
import { ApiError, queryKeys, send } from './client.js'

export type AutopilotChoice = 'approve' | 'skip'

function isAutopilotView(value: unknown): value is AutopilotView {
  return isRecord(value) && Array.isArray(value['requests']) && Array.isArray(value['log'])
}

export async function getAutopilot(): Promise<AutopilotView> {
  const raw = await send('GET', '/api/autopilot')
  if (!raw.ok || !isAutopilotView(raw.body)) {
    throw new ApiError(raw.status, '/api/autopilot')
  }
  return raw.body
}

// Throws ApiError 404 when the request is gone (approved elsewhere, or expired).
export async function chooseAutopilot(id: number, choice: AutopilotChoice): Promise<AutopilotView> {
  const path = `/api/autopilot/requests/${String(id)}/${choice}`
  const raw = await send('POST', path)
  if (!raw.ok || !isAutopilotView(raw.body)) {
    throw new ApiError(raw.status, path)
  }
  return raw.body
}

export function useAutopilot(enabled: boolean): UseQueryResult<AutopilotView> {
  return useQuery({ queryKey: queryKeys.autopilot, queryFn: getAutopilot, enabled, retry: false })
}

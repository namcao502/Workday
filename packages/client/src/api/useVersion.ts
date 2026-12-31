import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import type { VersionView } from '@workmate/core'
import { isRecord } from '../json.js'
import { ApiError, queryKeys, send } from './client.js'

const PATH = '/api/version'
const NOT_FOUND = 404
const REFRESH_MS = 5 * 60 * 1000

// A server from before this route: the page is newer than the server, so a restart is what is missing.
const OLD_SERVER: VersionView = { version: '', builtAt: null, outdated: true, source: null }

function isVersionView(value: unknown): value is VersionView {
  return (
    isRecord(value) &&
    typeof value['version'] === 'string' &&
    typeof value['outdated'] === 'boolean' &&
    (value['source'] === null || isRecord(value['source']))
  )
}

async function getVersion(): Promise<VersionView> {
  const raw = await send('GET', PATH)
  if (raw.status === NOT_FOUND) {
    return OLD_SERVER
  }
  if (!raw.ok || !isVersionView(raw.body)) {
    throw new ApiError(raw.status, PATH)
  }
  return raw.body
}

export function useVersion(): UseQueryResult<VersionView> {
  return useQuery({
    queryKey: queryKeys.version,
    queryFn: getVersion,
    refetchInterval: REFRESH_MS,
  })
}

export function isLatest({ outdated, source }: VersionView): boolean {
  return (
    !outdated &&
    (source === null ||
      (!source.unbuilt && source.packagesBehind === 0 && (source.commitsBehind ?? 0) === 0))
  )
}

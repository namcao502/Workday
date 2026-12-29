import type { AppError, ReadyToTestOutcome, TakeOutcome, WorkView } from '@workmate/core'
import { isRecord } from '../json.js'
import { ApiError, isPlainCode, readError, send, type RawResponse } from './client.js'

function isWorkView(value: unknown): value is WorkView {
  return isRecord(value) && Array.isArray(value['groups']) && isRecord(value['prs'])
}

export async function getWork(): Promise<WorkView> {
  const raw = await send('GET', '/api/work')
  if (!raw.ok || !isWorkView(raw.body)) {
    throw new ApiError(raw.status, '/api/work')
  }
  return withDefaults(raw.body)
}

// A server from before the dev deploys and session names sends neither: filled in, so the ticket tab still opens.
function withDefaults(work: WorkView): WorkView {
  const { deploys } = work as { readonly deploys?: WorkView['deploys'] }
  return {
    ...work,
    deploys: deploys ?? {},
    groups: work.groups.map((group) => ({
      ...group,
      items: group.items.map((item) =>
        item.kind === 'claudeWaiting'
          ? { ...item, title: (item as { readonly title?: string | null }).title ?? null }
          : item,
      ),
    })),
  }
}

// A refusal carries `{ ok: false, error: { code } }`; a named code is kept on the ApiError for errorText.
function refusal(raw: RawResponse, path: string): ApiError {
  const error = isRecord(raw.body) ? raw.body['error'] : undefined
  const code = isRecord(error) ? error['code'] : undefined
  return new ApiError(raw.status, path, isPlainCode(code) ? code : null)
}

async function post(path: string, method = 'POST'): Promise<Record<string, unknown>> {
  const raw = await send(method, path)
  if (!raw.ok || !isRecord(raw.body)) {
    throw refusal(raw, path)
  }
  return raw.body
}

export async function moveToReadyToTest(key: string): Promise<ReadyToTestOutcome> {
  const path = `/api/work/ready-to-test/${encodeURIComponent(key)}`
  const body = await post(path)
  const { status } = body
  if (status === 'failed' && typeof body['step'] === 'string') {
    return { status, step: body['step'] }
  }
  if (
    status === 'moved' ||
    status === 'alreadyPast' ||
    status === 'notFound' ||
    status === 'busy'
  ) {
    return { status }
  }
  throw new ApiError(200, path)
}

export async function markCommentsSeen(key: string): Promise<void> {
  await post(`/api/work/comments/${encodeURIComponent(key)}/seen`)
}

export async function markNudged(key: string): Promise<void> {
  await post(`/api/work/nudges/${encodeURIComponent(key)}`)
}

export async function clearNudge(key: string): Promise<void> {
  await post(`/api/work/nudges/${encodeURIComponent(key)}`, 'DELETE')
}

export async function ignoreLeftovers(key: string): Promise<void> {
  await post(`/api/work/leftovers/${encodeURIComponent(key)}`)
}

export async function unignoreLeftovers(key: string): Promise<void> {
  await post(`/api/work/leftovers/${encodeURIComponent(key)}`, 'DELETE')
}

export async function hideReview(repository: string, pullRequestId: number): Promise<void> {
  await post(`/api/work/reviews/${encodeURIComponent(repository)}/${String(pullRequestId)}/hide`)
}

export async function takeSuggestion(key: string): Promise<TakeOutcome> {
  const path = `/api/work/suggestions/${encodeURIComponent(key)}/take`
  const body = await post(path)
  if (body['ok'] === true) {
    return { ok: true }
  }
  if (typeof body['holder'] === 'string') {
    return { ok: false, holder: body['holder'] }
  }
  throw new ApiError(200, path)
}

export async function hideSuggestion(key: string): Promise<void> {
  await post(`/api/work/suggestions/${encodeURIComponent(key)}/hide`)
}

export type FixBugResult = { readonly ok: true } | { readonly ok: false; readonly error: AppError }

// A refusal is a result, not a throw: parentWorktreeMissing carries the parent's key for the message.
export function fixBug(key: string): Promise<FixBugResult> {
  return handToClaude(`/api/work/bugs/${encodeURIComponent(key)}/fix`)
}

export function fixReturned(key: string): Promise<FixBugResult> {
  return handToClaude(`/api/work/returned/${encodeURIComponent(key)}/fix`)
}

async function handToClaude(path: string): Promise<FixBugResult> {
  const raw = await send('POST', path)
  if (raw.ok && isRecord(raw.body) && raw.body['ok'] === true) {
    return { ok: true }
  }
  return { ok: false, error: readError(raw, path) }
}

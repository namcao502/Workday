import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import type { ReadyToTestOutcome, TakeOutcome, TicketContent, WorkView } from '@workmate/core'
import { useMemo } from 'react'
import { ApiError, isPlainCode, queryKeys } from './client.js'
import { useAccess } from './useMe.js'
import { useSettings } from './useSettings.js'
import {
  getWork,
  hideReview,
  fixBug,
  fixReturned,
  hideSuggestion,
  markCommentsSeen,
  clearNudge,
  ignoreLeftovers,
  unignoreLeftovers,
  markNudged,
  moveToReadyToTest,
  takeSuggestion,
  type FixBugResult,
} from './workApi.js'
import { markDbReviewDone, markTeamsSeen } from './teamsApi.js'
import { getTicketUpdate, markTicketUpdateViewed } from './ticketUpdateApi.js'
import { errorText } from '../errors.js'
import { t } from '../i18n.js'

// Refetch on work.changed / board.changed / workspace.changed is in useEvents.
export function useWork(): UseQueryResult<WorkView> {
  const canSee = useAccess().canSee('board')
  return useQuery({ queryKey: queryKeys.work, queryFn: getWork, enabled: canSee })
}

// The repo labels live in settings, which a remote device cannot read: it falls back to the repo name.
export function useRepoLabels(): Readonly<Record<string, string>> {
  const labels = useSettings().data?.config.azureDevOps?.repoLabels
  return labels ?? {}
}

// An ApiError means the server answered; anything else (fetch's TypeError) means it could not be reached.
export function actionErrorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code !== null) {
      return errorText({ code: error.code })
    }
    const status = String(error.status)
    // A 5xx is a fault the server logged (errorHandler.ts); the log is where the next step starts.
    return error.status >= 500
      ? t('api.serverFailedSeeLog', { status })
      : t('api.serverHitAnError', { status })
  }
  return t('api.couldNotReachTheWorkmateServer')
}

async function dbReviewDoneChecked(conversationKey: string): Promise<void> {
  const result = await markDbReviewDone(conversationKey)
  if (!result.ok) {
    const { code } = result.error
    throw new ApiError(400, '/api/teams/db-review/done', isPlainCode(code) ? code : null)
  }
}

export interface WorkActions {
  readonly readyToTest: (key: string) => Promise<ReadyToTestOutcome>
  readonly commentsSeen: (key: string) => Promise<void>
  readonly nudged: (key: string) => Promise<void>
  readonly ignoreLeftovers: (key: string) => Promise<void>
  readonly unignoreLeftovers: (key: string) => Promise<void>
  readonly undoNudged: (key: string) => Promise<void>
  readonly teamsSeen: (key: string, conversationId: string) => Promise<void>
  readonly hideReview: (repository: string, pullRequestId: number) => Promise<void>
  readonly take: (key: string) => Promise<TakeOutcome>
  readonly hideSuggestion: (key: string) => Promise<void>
  readonly dbReviewDone: (conversationKey: string) => Promise<void>
  readonly ticketUpdateViewed: (key: string, shown: TicketContent) => Promise<void>
  readonly ticketUpdateSeen: (key: string) => Promise<void>
  readonly fixBug: (key: string) => Promise<FixBugResult>
  readonly fixReturned: (key: string) => Promise<FixBugResult>
}

// Marks the content Jira shows now as viewed; nothing to do when no update is pending.
async function seenWithCurrent(key: string): Promise<void> {
  const update = await getTicketUpdate(key)
  if (update !== null) {
    await markTicketUpdateViewed(key, update.current)
  }
}

// Each call refetches the view itself, so the UI does not wait for the work.changed event.
export function useWorkActions(): WorkActions {
  const queryClient = useQueryClient()
  return useMemo(() => {
    async function refetched<Result>(result: Promise<Result>): Promise<Result> {
      const outcome = await result
      await queryClient.invalidateQueries({ queryKey: queryKeys.work })
      return outcome
    }
    return {
      readyToTest: (key) => refetched(moveToReadyToTest(key)),
      commentsSeen: (key) => refetched(markCommentsSeen(key)),
      nudged: (key) => refetched(markNudged(key)),
      ignoreLeftovers: (key) => refetched(ignoreLeftovers(key)),
      unignoreLeftovers: (key) => refetched(unignoreLeftovers(key)),
      undoNudged: (key) => refetched(clearNudge(key)),
      hideReview: (repository, id) => refetched(hideReview(repository, id)),
      take: (key) => refetched(takeSuggestion(key)),
      hideSuggestion: (key) => refetched(hideSuggestion(key)),
      dbReviewDone: (conversationKey) => refetched(dbReviewDoneChecked(conversationKey)),
      ticketUpdateViewed: (key, shown) => refetched(markTicketUpdateViewed(key, shown)),
      ticketUpdateSeen: (key) => refetched(seenWithCurrent(key)),
      fixBug: (key) => refetched(fixBug(key)),
      fixReturned: (key) => refetched(fixReturned(key)),
      teamsSeen: (key, conversationId) =>
        refetched(markTeamsSeen(key, conversationId).then(() => undefined)),
    }
  }, [queryClient])
}

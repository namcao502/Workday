import { useQueryClient } from '@tanstack/react-query'
import { isTicketKey, type WorkspaceView } from '@workmate/core'
import { useEffect, useRef } from 'react'
import { queryKeys } from '../api/client.js'
import { actionErrorText } from '../api/useWork.js'
import { openTicket } from '../api/workspaceApi.js'
import { errorText } from '../errors.js'
import { t } from '../i18n.js'

// A notice can point at a ticket whose tab was closed: its worktree opens again as a tab, rather than the page
// quietly showing another one. Only a hash just arrived at counts, so a tab closed on another device while this
// page shows it stays closed. A missing worktree is not made again from here; onProblem says so.
export function useReopenTicketTab(
  view: WorkspaceView | undefined,
  hash: string,
  hashTab: string | null,
  onProblem: (text: string | null) => void,
): void {
  const queryClient = useQueryClient()
  const checked = useRef<string | null>(null)
  const loaded = view !== undefined
  const missing =
    view !== undefined &&
    hashTab !== null &&
    isTicketKey(hashTab) &&
    !view.tabs.some((tab) => tab.id === hashTab)
  useEffect(() => {
    if (!loaded || checked.current === hash) {
      return
    }
    checked.current = hash
    const key = hashTab
    if (!missing || key === null) {
      return
    }
    openTicket(key, false)
      .then(async (outcome) => {
        if ('confirmRecreate' in outcome) {
          onProblem(t('workspace.worktreeGone', { key }))
          return
        }
        if (!outcome.ok) {
          onProblem(errorText(outcome.error))
          return
        }
        onProblem(outcome.warning === null ? null : errorText(outcome.warning))
        await queryClient.invalidateQueries({ queryKey: queryKeys.workspace })
      })
      .catch((error: unknown) => {
        onProblem(actionErrorText(error))
      })
  }, [loaded, hash, missing, hashTab, onProblem, queryClient])
}

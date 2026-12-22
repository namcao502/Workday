import { ArrowDown, ArrowsRotateRight, ArrowUp, CodeFork } from '@gravity-ui/icons'
import { Button, Spinner } from '@heroui/react'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { chatKey } from '../api/useWorkspace.js'
import { fetchSessionGit } from '../api/workspaceApi.js'
import { t } from '../i18n.js'

interface BranchStatusProps {
  readonly session: string
  readonly branch: string
  readonly ahead: number | null // null: the branch has no upstream yet
  readonly behind: number | null
}

function syncText(ahead: number | null, behind: number | null): React.JSX.Element {
  if (ahead === null || behind === null) {
    return <span className="text-muted">{t('workspace.branchUnpublished')}</span>
  }
  if (ahead === 0 && behind === 0) {
    return <span className="text-muted">{t('workspace.branchUpToDate')}</span>
  }
  return (
    <span className="flex flex-wrap items-center gap-x-3">
      {behind === 0 ? null : (
        <span className="flex items-center gap-0.5 text-warning">
          <ArrowDown width={12} height={12} aria-hidden="true" />
          {t('workspace.branchPull', { count: behind })}
        </span>
      )}
      {ahead === 0 ? null : (
        <span className="flex items-center gap-0.5 text-accent">
          <ArrowUp width={12} height={12} aria-hidden="true" />
          {t('workspace.branchPush', { count: ahead })}
        </span>
      )}
    </span>
  )
}

// The session's branch in the model popup, with the commits to pull and to push as VS Code shows them. Opening
// the popup fetches, so what there is to pull is current; the button fetches again.
export function BranchStatus({
  session,
  branch,
  ahead,
  behind,
}: BranchStatusProps): React.JSX.Element {
  const queryClient = useQueryClient()
  const [fetching, setFetching] = useState(false)
  const [failed, setFailed] = useState(false)
  const busy = useRef(false)

  async function fetchNow(): Promise<void> {
    if (busy.current) {
      return
    }
    busy.current = true
    setFetching(true)
    try {
      await fetchSessionGit(session)
      setFailed(false)
    } catch {
      setFailed(true)
    } finally {
      busy.current = false
      setFetching(false)
      await queryClient.invalidateQueries({ queryKey: chatKey(session) })
    }
  }
  const fetchRef = useRef(fetchNow)
  fetchRef.current = fetchNow

  useEffect(() => {
    void fetchRef.current()
  }, [session])

  return (
    <span className="flex w-full flex-col gap-0.5" aria-label={t('workspace.branch')}>
      <span className="flex items-center gap-1">
        <CodeFork width={14} height={14} aria-hidden="true" className="shrink-0" />
        <span className="min-w-0 flex-1 truncate text-accent">{branch}</span>
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          className="size-7 min-w-7"
          aria-label={t('workspace.branchFetch')}
          isDisabled={fetching}
          onPress={() => {
            void fetchNow()
          }}
        >
          {fetching ? (
            <Spinner size="sm" aria-hidden="true" />
          ) : (
            <ArrowsRotateRight width={14} height={14} aria-hidden="true" />
          )}
        </Button>
      </span>
      {syncText(ahead, behind)}
      {failed ? (
        <span className="text-danger" role="status">
          {t('workspace.branchFetchFailed')}
        </span>
      ) : null}
    </span>
  )
}

import { ArrowDown, ArrowsRotateRight, ArrowUp, CodeFork } from '@gravity-ui/icons'
import { Button, Spinner } from '@heroui/react'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { chatKey } from '../api/useWorkspace.js'
import { fetchSessionGit } from '../api/workspaceApi.js'
import { t } from '../i18n.js'
import { Tip } from '../ui/Tip.js'

interface BranchStatusProps {
  readonly session: string
  readonly branch: string
  readonly ahead: number | null // null: the branch has no upstream yet
  readonly behind: number | null
  readonly added: number // lines changed in the working tree
  readonly removed: number
}

interface CommitCountProps {
  readonly icon: React.ReactNode
  readonly count: number
  readonly text: string // "2 to pull": the hint, and the text itself on a touch screen, which has no hover
  readonly tone: string
}

function CommitCount({ icon, count, text, tone }: CommitCountProps): React.JSX.Element {
  return (
    <Tip
      content={text}
      className={`flex items-center gap-0.5 tabular-nums ${count === 0 ? 'text-muted' : tone}`}
    >
      {icon}
      <span aria-hidden="true" className="pointer-coarse:hidden">
        {count}
      </span>
      <span className="sr-only pointer-coarse:not-sr-only">{text}</span>
    </Tip>
  )
}

export function ChangedLines({
  added,
  removed,
}: Pick<BranchStatusProps, 'added' | 'removed'>): React.JSX.Element | null {
  if (added === 0 && removed === 0) {
    return null
  }
  return (
    <span className="ml-auto flex gap-1 tabular-nums">
      <span className="text-success">+{added}</span>
      <span className="text-danger">-{removed}</span>
    </span>
  )
}

function syncText(ahead: number | null, behind: number | null): React.JSX.Element {
  if (ahead === null || behind === null) {
    return <span className="text-muted">{t('workspace.branchUnpublished')}</span>
  }
  // Both counts always show, a zero muted, so "nothing to pull" reads as checked rather than missing.
  return (
    <>
      <CommitCount
        icon={<ArrowDown width={12} height={12} aria-hidden="true" />}
        count={behind}
        text={t('workspace.branchPull', { count: behind })}
        tone="text-warning"
      />
      <CommitCount
        icon={<ArrowUp width={12} height={12} aria-hidden="true" />}
        count={ahead}
        text={t('workspace.branchPush', { count: ahead })}
        tone="text-accent"
      />
    </>
  )
}

// The session's branch in the model popup, with the commits to pull and to push as VS Code shows them. Opening
// the popup fetches, so what there is to pull is current; the button fetches again.
export function BranchStatus({
  session,
  branch,
  ahead,
  behind,
  added,
  removed,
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
    <span className="flex w-full flex-col gap-0.5 text-xs" aria-label={t('workspace.branch')}>
      <span className="flex items-center gap-1">
        <CodeFork width={14} height={14} aria-hidden="true" className="shrink-0" />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{branch}</span>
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
      <span className="flex flex-wrap items-center gap-x-3">
        {syncText(ahead, behind)}
        <ChangedLines added={added} removed={removed} />
      </span>
      {failed ? (
        <span className="text-danger" role="status">
          {t('workspace.branchFetchFailed')}
        </span>
      ) : null}
    </span>
  )
}

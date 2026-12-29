import { Chip } from '@heroui/react'
import {
  repoLabel,
  type BoardRow,
  type ReviewWait,
  type TodoGroup,
  type TodoItem,
} from '@workmate/core'
import { useState } from 'react'
import { useAccess } from '../api/useMe.js'
import { useSettings } from '../api/useSettings.js'
import { errorText } from '../errors.js'
import { actionErrorText, useRepoLabels, useWorkActions } from '../api/useWork.js'
import type { FixBugResult } from '../api/workApi.js'
import { t, type Language } from '../i18n.js'
import { navigateToWorkspace } from '../shell/pages.js'
import { BulkNudgeDialog } from './BulkNudgeDialog.js'
import { offerUndo } from '../ui/undo.js'
import { KeyPill } from './KeyPill.js'
import { ReviewNudgeDialog } from './ReviewNudgeDialog.js'
import type { RowWorkspace } from './RowMenu.js'
import { TicketUpdateDialog } from './TicketUpdateDialog.js'
import { TodoRow, type TodoButton } from './TodoRow.js'
import { todoText } from './todoText.js'

interface TodoViewProps {
  readonly groups: readonly TodoGroup[]
  readonly rows: readonly BoardRow[]
  readonly language: Language
  readonly workspace?: RowWorkspace | undefined
  readonly onDone: (ticketKey: string) => void
  readonly onReadyToTest: (ticketKey: string, steps: readonly string[]) => void
}

const ICONS: Readonly<Record<TodoItem['kind'], string>> = {
  claudeWaiting: 'C',
  teamsMessage: 'T',
  readyToTest: '>',
  prReview: 'R',
  prBlocked: '!',
  prComments: '#',
  prWaiting: 'R',
  prLeftover: 'P',
  jiraUpdated: 'J',
  jiraDone: '✓',
  dbReview: 'D',
  qcBugReply: 'Q',
  qcBug: 'Q',
  returned: 'Q',
  overdue: '!',
}

function overdueButton(ticketKey: string, workspace: RowWorkspace): TodoButton {
  if (workspace.openKeys.has(ticketKey)) {
    return {
      id: 'open',
      label: t('board.open'),
      onClick: () => {
        workspace.onOpen(ticketKey)
      },
    }
  }
  return {
    id: 'start',
    label: t('board.start'),
    disabled: workspace.starting.has(ticketKey),
    onClick: () => {
      workspace.onStart(ticketKey)
    },
  }
}

interface GroupHeaderProps {
  readonly ticketKey: string | null
  readonly rows: readonly BoardRow[]
}

// GroupHeader shows the summary when the ticket is on the board, so its rows need not repeat it.
function hasHeaderSummary(ticketKey: string | null, rows: readonly BoardRow[]): boolean {
  return ticketKey !== null && rows.some((row) => row.ticket.key === ticketKey)
}

function GroupHeader({ ticketKey, rows }: GroupHeaderProps): React.JSX.Element | null {
  if (ticketKey === null) {
    return null
  }
  const row = rows.find((candidate) => candidate.ticket.key === ticketKey)
  return (
    <div className="flex items-center gap-2 py-1.5">
      {row === undefined ? (
        <Chip size="sm" color="accent">
          {ticketKey}
        </Chip>
      ) : (
        <KeyPill ticketKey={ticketKey} url={row.url} />
      )}
      <span className="text-sm font-medium [overflow-wrap:anywhere]">
        {row?.ticket.summary ?? ''}
      </span>
    </div>
  )
}

// Only a review to wait for, and no due date near: nothing to do today beyond a reminder.
function isQuietWait(group: TodoGroup): boolean {
  return group.items.every((item) => item.kind === 'prWaiting' && item.due === 'none')
}

// The least pressing kind: it stays under the reviews to ask for.
function isLeftoverOnly(group: TodoGroup): boolean {
  return group.items.every((item) => item.kind === 'prLeftover')
}

export function TodoView({
  groups,
  rows,
  language,
  workspace,
  onDone,
  onReadyToTest,
}: TodoViewProps): React.JSX.Element {
  const access = useAccess()
  const timeZone = useSettings().data?.config.timeZone
  const canAct = access.canAct('board')
  const actions = useWorkActions()
  const repoLabels = useRepoLabels()
  const [message, setMessage] = useState<string | null>(null)
  const [nudging, setNudging] = useState<ReviewWait | null>(null)
  const [bulkOpen, setBulkOpen] = useState(false)
  const [quietOpen, setQuietOpen] = useState(false)
  const [changesKey, setChangesKey] = useState<string | null>(null)
  const ticketOf = (key: string): BoardRow['ticket'] | undefined =>
    rows.find((row) => row.ticket.key === key)?.ticket

  async function run(call: () => Promise<void>): Promise<void> {
    setMessage(null)
    try {
      await call()
    } catch (error: unknown) {
      setMessage(actionErrorText(error))
    }
  }

  async function handToClaude(call: () => Promise<FixBugResult>): Promise<void> {
    setMessage(null)
    try {
      const result = await call()
      if (!result.ok) {
        setMessage(errorText(result.error))
      }
    } catch (error: unknown) {
      setMessage(actionErrorText(error))
    }
  }

  async function copySql(sql: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(sql)
      setMessage(t('board.sqlCopied'))
    } catch {
      setMessage(t('board.couldNotCopyTheSql'))
    }
  }

  // Its PRs open now leave the list; one opened later shows again.
  function ignoreButton(ticketKey: string): TodoButton {
    return {
      id: 'ignore',
      label: t('board.ignore'),
      onClick: () => {
        void run(async () => {
          await actions.ignoreLeftovers(ticketKey)
          offerUndo(t('board.leftoversIgnored', { key: ticketKey }), () =>
            actions.unignoreLeftovers(ticketKey),
          )
        })
      },
    }
  }

  function buttonsFor(item: TodoItem): readonly TodoButton[] {
    switch (item.kind) {
      case 'claudeWaiting':
        return [
          {
            id: 'open',
            label: t('board.open'),
            onClick: () => {
              navigateToWorkspace(item.tab, item.session)
            },
          },
        ]
      case 'readyToTest': {
        const failedBuild = item.deploy?.failedBuild ?? null
        const move: readonly TodoButton[] = canAct
          ? [
              {
                id: 'move',
                label: item.steps.map((step) => `-> ${step}`).join(' '),
                onClick: () => {
                  onReadyToTest(item.ticketKey, item.steps)
                },
              },
            ]
          : []
        const build: readonly TodoButton[] =
          failedBuild === null
            ? []
            : [{ id: 'build', label: t('board.viewBuild'), href: failedBuild.url }]
        return [...move, ...build]
      }
      case 'prReview': {
        const { review } = item
        const view: TodoButton = { id: 'view', label: t('board.viewPr'), href: review.url }
        const hide: TodoButton = {
          id: 'hide',
          label: t('board.hide'),
          onClick: () => {
            void run(() => actions.hideReview(review.repository, review.pullRequestId))
          },
        }
        return canAct ? [view, hide] : [view]
      }
      case 'prLeftover': {
        const links = item.prs.map(({ key, branch, pr }) => ({
          id: key,
          label:
            item.prs.length === 1
              ? t('board.viewPr')
              : `${repoLabel(pr.repository, repoLabels)} ${branch}`,
          href: pr.url,
        }))
        return canAct ? [...links, ignoreButton(item.ticketKey)] : links
      }
      case 'prBlocked':
        return [{ id: 'view', label: t('board.viewPr'), href: item.pr.pr.url }]
      case 'prWaiting':
        return canAct
          ? [
              {
                id: 'remind',
                label: t('board.remind'),
                onClick: () => {
                  setNudging(item)
                },
              },
              ignoreButton(item.ticketKey),
            ]
          : [{ id: 'view', label: t('board.viewPr'), href: item.prs[0]?.pr.url ?? '' }]
      case 'prComments': {
        // Claude already got pr-comments for them (auto lines); Seen only clears the row, View PR also opens it.
        const seen = (): void => {
          void run(() => actions.commentsSeen(item.ticketKey))
        }
        const view: TodoButton = {
          id: 'view',
          label: t('board.viewPr'),
          href: item.url,
          onClick: () => {
            if (canAct) {
              seen()
            }
          },
        }
        return canAct ? [view, { id: 'seen', label: t('board.seen'), onClick: seen }] : [view]
      }
      case 'jiraDone':
        return canAct
          ? [
              {
                id: 'done',
                label: t('board.markDone'),
                onClick: () => {
                  onDone(item.ticketKey)
                },
              },
            ]
          : []
      case 'teamsMessage':
        return [
          {
            id: 'open',
            label: t('board.open'),
            onClick: () => {
              navigateToWorkspace(item.ticketKey, null, item.item.conversationId)
            },
          },
          {
            id: 'seen',
            label: t('board.seen'),
            onClick: () => {
              void run(() => actions.teamsSeen(item.ticketKey, item.item.conversationId))
            },
          },
        ]
      case 'dbReview': {
        const { sql, conversationKey } = item.approval
        const copy: TodoButton = {
          id: 'copy',
          label: t('board.copySql'),
          disabled: sql === '',
          onClick: () => {
            void copySql(sql)
          },
        }
        const done: TodoButton = {
          id: 'done',
          label: t('board.done3'),
          onClick: () => {
            void run(() => actions.dbReviewDone(conversationKey))
          },
        }
        return canAct ? [copy, done] : [copy]
      }
      case 'jiraUpdated':
        return [
          ...(canAct
            ? [
                {
                  id: 'seen',
                  label: t('board.seen'),
                  onClick: () => {
                    void run(() => actions.ticketUpdateSeen(item.ticketKey))
                  },
                },
              ]
            : []),
          {
            id: 'changes',
            label: t('board.viewChanges'),
            onClick: () => {
              setChangesKey(item.ticketKey)
            },
          },
        ]
      case 'qcBug':
        return canAct
          ? [
              {
                id: 'fix',
                label: t('board.fix'),
                onClick: () => {
                  void handToClaude(() => actions.fixBug(item.ticketKey))
                },
              },
            ]
          : []
      case 'returned':
        return canAct
          ? [
              {
                id: 'fix',
                label: t('board.giveToClaude'),
                onClick: () => {
                  void handToClaude(() => actions.fixReturned(item.ticketKey))
                },
              },
            ]
          : []
      case 'qcBugReply':
        return [
          {
            id: 'reply',
            label: t('board.reply'),
            onClick: () => {
              navigateToWorkspace(item.parentKey, null, '')
            },
          },
        ]
      case 'overdue':
        return workspace === undefined ? [] : [overdueButton(item.ticketKey, workspace)]
    }
  }

  const waits = groups.flatMap((group) => group.items).filter((item) => item.kind === 'prWaiting')
  const quietGroups = groups.filter(isQuietWait)
  // One alone keeps its own row: folding it would only hide its button.
  const quiet = quietGroups.length > 1 ? quietGroups : []
  const others = groups.filter((group) => !quiet.includes(group))
  const longest = Math.max(0, ...waits.map((wait) => wait.days ?? 0))

  const section = (group: TodoGroup, index: number): React.JSX.Element => (
    <section
      key={group.ticketKey ?? `group-${String(index)}`}
      className={`rounded-2xl px-3 py-1 ${group.neededNow ? 'bg-info-soft' : 'bg-surface shadow-surface'}`}
    >
      <GroupHeader ticketKey={group.ticketKey} rows={rows} />
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
        {group.items.map((item, itemIndex) => {
          const text = todoText(item, {
            ticketOf,
            repoLabels,
            language,
            timeZone,
            summaryInHeader: hasHeaderSummary(group.ticketKey, rows),
          })
          return (
            <TodoRow
              key={`${item.kind}-${String(itemIndex)}`}
              icon={ICONS[item.kind]}
              tone={text.tone}
              title={text.title}
              detail={text.detail}
              buttons={buttonsFor(item)}
            />
          )
        })}
      </ul>
    </section>
  )

  return (
    <div className="flex flex-col gap-3">
      {message === null ? null : (
        <p className="text-sm text-muted" role="status">
          {message}
        </p>
      )}
      {others.filter((group) => !isLeftoverOnly(group)).map(section)}
      {quiet.length === 0 ? null : (
        <section className="rounded-2xl bg-surface px-3 py-1 shadow-surface">
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
            <TodoRow
              icon={ICONS.prWaiting}
              tone="accent"
              title={t('board.ticketsWaitForReview', { count: String(quiet.length) })}
              detail={longest === 0 ? '' : t('board.longestReviewWait', { days: String(longest) })}
              buttons={[
                {
                  id: 'show',
                  label: quietOpen ? t('board.hideList') : t('board.showList'),
                  onClick: () => {
                    setQuietOpen(!quietOpen)
                  },
                },
                ...(canAct
                  ? [
                      {
                        id: 'together',
                        label: t('board.remindTogether'),
                        onClick: () => {
                          setBulkOpen(true)
                        },
                      },
                    ]
                  : []),
              ]}
            />
          </ul>
        </section>
      )}
      {quietOpen ? quiet.map(section) : null}
      {others.filter(isLeftoverOnly).map(section)}
      {nudging === null ? null : (
        <ReviewNudgeDialog
          wait={nudging}
          onClose={() => {
            setNudging(null)
          }}
        />
      )}
      {bulkOpen ? (
        <BulkNudgeDialog
          waits={waits}
          onClose={() => {
            setBulkOpen(false)
          }}
        />
      ) : null}
      {changesKey === null ? null : (
        <TicketUpdateDialog
          ticketKey={changesKey}
          canAct={canAct}
          onClose={() => {
            setChangesKey(null)
          }}
        />
      )}
    </div>
  )
}

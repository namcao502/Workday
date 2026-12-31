import { PlugConnection, SquareDashed } from '@gravity-ui/icons'
import {
  sessionLabel,
  type BoardRow,
  type SessionView,
  type WorkspaceTab,
  type WorkspaceView,
} from '@workmate/core'
import { useQuery } from '@tanstack/react-query'
import { Alert, Button } from '@heroui/react'
import { useEffect, useRef, useState } from 'react'
import { useStartWarning, useWorkspace, useWorkspaceActions } from '../api/useWorkspace.js'
import { t } from '../i18n.js'
import {
  navigateTo,
  navigateToWorkspace,
  teamsConversationFromHash,
  workspaceSelectionFromHash,
  type WorkspaceSelection,
} from '../shell/pages.js'
import { ActionMenu } from '../ui/ActionMenu.js'
import { ConfirmDialog } from '../ui/ConfirmDialog.js'
import { currentHash } from '../shell/appHash.js'
import { useCompact, useNarrow } from '../shell/useNarrow.js'
import { Page, PageHeading } from '../ui/Page.js'
import { SplitView } from '../ui/SplitView.js'
import { useStoredSplit } from '../ui/useStoredSplit.js'
import { TicketInfoBar, TicketInfoToggle } from './TicketInfoBar.js'
import { chatDrafts } from './chatDrafts.js'
import { ClaudePane } from './ClaudePane.js'
import { isOpenFileRequest, OPEN_FILE_EVENT, type OpenFileRequest } from './fileLinks.js'
import { LeftPane } from './LeftPane.js'
import { PaneTabs, writeTab, type PhonePane } from './paneTabs.js'
import {
  rememberedSelection,
  rememberSelection,
  resolveSelection,
  withRemembered,
} from './selection.js'
import { isChatDetailKey, toggleChatDetail } from './chatDetail.js'
import { requestNoticePermission } from './useClaudeNotices.js'
import { useReopenTicketTab } from './useReopenTicketTab.js'
import { folderName, tabLabel, WorkspaceTabs, type MenuTicket } from './WorkspaceTabs.js'
import { getBoard, queryKeys } from '../api/client.js'
import { rowsForView } from '../board/boardView.js'
import { useTicketLauncher } from '../board/useTicketLauncher.js'
import { offerUndo } from '../ui/undo.js'
import './workspace.css'
import { EmptyState } from '../ui/EmptyState.js'
import { LoadError } from '../ui/LoadError.js'
import { SkeletonPanes } from '../ui/SkeletonLayouts.js'

const DEFAULT_SHARE = 0.5
const MIN_PANE_PX = 240

// What the + menu offers: the tickets of the board's Working view that have no tab yet, in its order.
function ticketsToOpen(rows: readonly BoardRow[], view: WorkspaceView): readonly MenuTicket[] {
  const open = new Set([...view.tabs.map((tab) => tab.id), ...view.starting])
  return rowsForView(rows, 'working', '')
    .filter((row) => !open.has(row.ticket.key))
    .map((row) => ({ key: row.ticket.key, summary: row.ticket.summary }))
}

function useHashSelection(): WorkspaceSelection {
  const [selection, setSelection] = useState(() => workspaceSelectionFromHash(currentHash()))
  // Read once: the sidebar link carries no tab, so the page opens where the user left it.
  const [remembered] = useState(rememberedSelection)
  useEffect(() => {
    function handleHashChange(): void {
      setSelection(workspaceSelectionFromHash(currentHash()))
    }
    window.addEventListener('hashchange', handleHashChange)
    return () => {
      window.removeEventListener('hashchange', handleHashChange)
    }
  }, [])
  return withRemembered(selection, remembered)
}

// Opening a finished session while the window has focus counts as reading it.
function useMarkSeen(
  current: SessionView | undefined,
  markSeen: (name: string) => Promise<void>,
): void {
  const name = current?.name
  const finished = current?.wait === 'finished'
  useEffect(() => {
    if (name === undefined || !finished) {
      return undefined
    }
    function mark(): void {
      if (name !== undefined && document.hasFocus()) {
        void markSeen(name)
      }
    }
    mark()
    window.addEventListener('focus', mark)
    return () => {
      window.removeEventListener('focus', mark)
    }
  }, [name, finished, markSeen])
}

export function WorkspacePage(): React.JSX.Element {
  const workspace = useWorkspace()
  const actions = useWorkspaceActions()
  const selection = useHashSelection()
  const { warning, setWarning } = useStartWarning()
  const board = useQuery({ queryKey: queryKeys.board, queryFn: getBoard })
  const launcher = useTicketLauncher()
  const [closing, setClosing] = useState<WorkspaceTab | null>(null)
  const [keeping, setKeeping] = useState<WorkspaceTab | null>(null) // Close other tabs, waiting for a yes
  const [closingSession, setClosingSession] = useState<{
    readonly tabId: string
    readonly name: string
  } | null>(null)
  const view = workspace.data
  const hash = currentHash()
  useReopenTicketTab(view, hash, workspaceSelectionFromHash(hash).tab, setWarning)
  const { tab, session } = resolveSelection(view?.tabs ?? [], selection)
  const tabId = tab?.id ?? null
  useEffect(() => {
    if (tabId !== null) {
      rememberSelection({ tab: tabId, session })
    }
  }, [tabId, session])
  useMarkSeen(
    view?.sessions.find((candidate) => candidate.name === session),
    actions.markSeen,
  )

  // Each tab keeps its own share and hidden pane; a new one opens on the chat alone.
  const split = useStoredSplit(tab?.id ?? '', 'left')
  // A phone or tablet shows one pane at a time: Claude first, the files on request (not stored, the wide
  // layout keeps its own). Two panes below 1024px squeeze the chat to a word per line.
  const onePane = useCompact()
  const [phonePane, setPhonePane] = useState<'claude' | 'files'>('claude')
  const hidden = onePane ? (phonePane === 'claude' ? 'left' : 'right') : split.hidden
  // One pane at a time picks any from one row: the left pane opens on the tab picked from the chat.
  function pickPane(paneTabId: string, pane: PhonePane): void {
    if (pane === 'chat') {
      setPhonePane('claude')
      return
    }
    writeTab(paneTabId, pane)
    if (onePane) {
      setPhonePane('files')
    } else {
      split.setHidden('none')
    }
  }
  // A phone opens the ticket bar from a button in the pane tab row, so the chat keeps the height.
  const narrow = useNarrow()
  const [infoOpen, setInfoOpen] = useState(false)
  const showBoth = useRef(() => {})
  useEffect(() => {
    showBoth.current = () => {
      if (onePane) {
        setPhonePane('files')
      } else {
        split.setHidden('none')
      }
    }
  })

  // A file link in the chat opens the file in this tab's Files view, showing the pane if it was hidden.
  const [fileRequest, setFileRequest] = useState<OpenFileRequest | null>(null)
  useEffect(() => {
    function open(event: Event): void {
      if (
        event instanceof CustomEvent &&
        isOpenFileRequest(event.detail) &&
        event.detail.tabId === tabId
      ) {
        showBoth.current()
        setFileRequest(event.detail)
      }
    }
    window.addEventListener(OPEN_FILE_EVENT, open)
    return () => {
      window.removeEventListener(OPEN_FILE_EVENT, open)
    }
  }, [tabId])

  // A Teams notice must be visible even if the left pane was hidden.
  const teamsConversation = teamsConversationFromHash(currentHash())
  useEffect(() => {
    if (teamsConversation !== null) {
      showBoth.current()
    }
  }, [teamsConversation, selection])

  useEffect(() => {
    requestNoticePermission()
  }, [])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (isChatDetailKey(event)) {
        event.preventDefault()
        toggleChatDetail()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  if (view === undefined) {
    return (
      <Page title={t('workspace.workspace')}>
        {workspace.isError ? (
          <LoadError error={workspace.error} onRetry={() => void workspace.refetch()} />
        ) : (
          <SkeletonPanes label={t('workspace.loading')} />
        )}
      </Page>
    )
  }
  if (!view.configured) {
    return (
      <Page title={t('workspace.workspace')}>
        <EmptyState
          icon={<PlugConnection aria-hidden="true" />}
          message={t('workspace.setTheDevRepoInSettings')}
          action={{
            label: t('workspace.openSettings'),
            onPress: () => {
              navigateTo('settings')
            },
          }}
        />
      </Page>
    )
  }

  const infoToggle =
    narrow && tab?.kind === 'ticket' ? (
      <TicketInfoToggle
        open={infoOpen}
        onToggle={() => {
          setInfoOpen(!infoOpen)
        }}
      />
    ) : null

  function showBothNow(): void {
    if (onePane) {
      setPhonePane(hidden === 'left' ? 'files' : 'claude')
    } else {
      split.setHidden('none')
    }
  }

  function closeTab(target: WorkspaceTab): void {
    setClosing(target)
  }

  // A new session may get the closed one's name; it must not open with that one's unsent prompt.
  function closeSession(name: string): void {
    void actions.closeSession(name).then(() => {
      chatDrafts.forget(name)
    })
  }

  function openNewSession(paneTabId: string): void {
    void actions.addSession(paneTabId).then((name) => {
      if (name !== null) {
        navigateToWorkspace(paneTabId, name)
      }
    })
  }

  // As in the WPF app a session that is still running asks first; an idle one closes at once.
  function closeSessionOf(paneTab: WorkspaceTab, name: string): void {
    if (view?.sessions.some((candidate) => candidate.name === name && candidate.running) === true) {
      setClosingSession({ tabId: paneTab.id, name })
      return
    }
    closeSession(name)
    navigateToWorkspace(paneTab.id)
  }

  const closingLabel =
    closingSession === null
      ? ''
      : sessionLabel(
          closingSession.name,
          view.sessions.find(({ name }) => name === closingSession.name)?.title ?? null,
        )

  function confirmCloseOthers(): void {
    if (keeping !== null && view !== undefined) {
      for (const other of view.tabs) {
        if (other.id !== keeping.id) {
          void actions.closeTab(other.id)
        }
      }
      navigateToWorkspace(keeping.id)
    }
    setKeeping(null)
  }

  function confirmClose(): void {
    if (closing !== null) {
      void actions.closeTab(closing.id)
      if (closing.id === tab?.id) {
        navigateToWorkspace(null)
      }
    }
    setClosing(null)
  }

  const tabs = (
    <WorkspaceTabs
      // Wide, the ticket or folder is named right beside it.
      named={onePane}
      tabs={view.tabs}
      summaries={Object.fromEntries(
        (board.data?.rows ?? []).map(({ ticket }) => [ticket.key, ticket.summary]),
      )}
      sessions={view.sessions}
      selectedId={tab?.id ?? null}
      recentFolders={view.recentFolders}
      tickets={ticketsToOpen(board.data?.rows ?? [], view)}
      onOpenTicket={launcher.open}
      onSelect={(id) => {
        navigateToWorkspace(id)
      }}
      onClose={closeTab}
      onCloseOthers={setKeeping}
      onAddTerminal={(folder) => {
        void actions.addTerminal(folder).then((id) => {
          if (id !== null) {
            navigateToWorkspace(id)
          }
        })
      }}
      onForgetFolder={(folder) => {
        const index = view.recentFolders.indexOf(folder)
        void actions.forgetRecentFolder(folder).then(() => {
          offerUndo(t('workspace.folderRemoved', { name: folderName(folder) }), () =>
            actions.rememberRecentFolder(folder, index),
          )
        })
      }}
    />
  )
  // Wide: the open tab's facts, the panes a press opens beside the chat, and the less-used actions.
  const tabHeader =
    onePane || tab === null ? null : (
      <>
        {tab.kind === 'ticket' ? <TicketInfoBar ticketKey={tab.id} inTopBar /> : null}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {hidden === 'left' ? (
            <PaneTabs
              tabId={tab.id}
              session={session}
              isTicket={tab.kind === 'ticket'}
              current={null}
              withChat={false}
              onPick={(pane) => {
                pickPane(tab.id, pane)
              }}
            />
          ) : null}
          <ActionMenu
            label={t('workspace.tabActions')}
            actions={[
              {
                label: t('workspace.newClaudeSession'),
                disabled: false,
                onSelect: () => {
                  openNewSession(tab.id)
                },
              },
              ...(hidden === 'none'
                ? [
                    {
                      label: t('workspace.hideChat'),
                      disabled: false,
                      onSelect: () => {
                        split.setHidden('right')
                      },
                    },
                  ]
                : []),
              {
                label: t('ui.closeOtherTabs'),
                disabled: view.tabs.length < 2,
                onSelect: () => {
                  setKeeping(tab)
                },
              },
            ]}
          />
        </div>
      </>
    )

  const heading = onePane || tab === null ? t('workspace.workspace') : tabLabel(tab)
  return (
    <section className="flex h-full min-h-0 flex-col gap-3 px-3 pb-4 max-[719px]:gap-2 max-[719px]:px-2 max-[719px]:pb-0 md:px-6">
      <PageHeading
        title={heading}
        // Shown by the actions instead, after the tab button.
        hideTitle={!onePane}
        actions={
          <>
            {tabs}
            {onePane || tab?.kind === 'ticket' ? null : (
              <span className="truncate text-lg font-semibold" aria-hidden="true">
                {heading}
              </span>
            )}
            {tabHeader}
          </>
        }
      />
      {launcher.error === null ? null : (
        <p role="alert" className="text-sm text-danger">
          {launcher.error}
        </p>
      )}
      {warning === null ? null : (
        <Alert status="warning">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>{warning}</Alert.Title>
          </Alert.Content>
          <Button
            variant="secondary"
            size="sm"
            onPress={() => {
              setWarning(null)
            }}
          >
            {t('workspace.dismiss')}
          </Button>
        </Alert>
      )}
      {tab?.kind === 'ticket' && onePane && (!narrow || infoOpen) ? (
        <TicketInfoBar ticketKey={tab.id} />
      ) : null}
      {tab === null || session === null ? (
        <EmptyState
          icon={<SquareDashed aria-hidden="true" />}
          message={t('workspace.noOpenTabs')}
          action={{
            label: t('workspace.openTickets'),
            onPress: () => {
              navigateTo('tickets')
            },
          }}
        />
      ) : (
        <SplitView
          className="flex-1"
          share={split.share ?? DEFAULT_SHARE}
          onShareChange={split.setShare}
          hidden={hidden}
          minPx={MIN_PANE_PX}
          left={
            hidden === 'left' ? null : (
              // Distinct keys per sibling: a key shared with ClaudePane left old panes mounted on tab switch.
              <LeftPane
                key={`left-${tab.id}`}
                tab={tab}
                session={session}
                teamsConversation={teamsConversation}
                fileRequest={fileRequest?.tabId === tab.id ? fileRequest : null}
                headerEnd={infoToggle}
                chatHidden={hidden === 'right'}
                onWide={
                  onePane
                    ? undefined
                    : (wide) => {
                        split.setHidden(wide ? 'right' : 'none')
                      }
                }
                onPhoneChat={
                  onePane
                    ? () => {
                        pickPane(tab.id, 'chat')
                      }
                    : undefined
                }
                toggle={
                  hidden === 'right'
                    ? {
                        label: onePane ? 'Claude' : t('workspace.showChat'),
                        kind: 'showBoth',
                        onPress: showBothNow,
                      }
                    : {
                        label: t('workspace.hidePanel'),
                        kind: 'hideLeft',
                        onPress: () => {
                          split.setHidden('left')
                        },
                      }
                }
              />
            )
          }
          right={view.tabs.map((paneTab) => {
            const active = paneTab.id === tab.id
            // A hidden pane shows nothing, so any of its sessions will do; every one stays mounted.
            const shown = active ? session : (paneTab.sessions[0] ?? '')
            return (
              <ClaudePane
                key={`claude-${paneTab.id}`}
                tab={paneTab}
                active={active}
                selected={shown}
                sessions={view.sessions}
                headerEnd={active ? infoToggle : null}
                onSelect={(name) => {
                  navigateToWorkspace(paneTab.id, name)
                }}
                onAdd={() => {
                  openNewSession(paneTab.id)
                }}
                onClose={(name) => {
                  closeSessionOf(paneTab, name)
                }}
                onPhonePane={
                  // While the left pane shows, the chat pane is hidden and its row with it.
                  onePane && phonePane === 'claude'
                    ? (pane) => {
                        pickPane(paneTab.id, pane)
                      }
                    : undefined
                }
              />
            )
          })}
        />
      )}
      {launcher.recreateKey === null ? null : (
        <ConfirmDialog
          message={t('board.recreateTheWorktree', { recreateKey: launcher.recreateKey })}
          confirmLabel={t('board.recreate')}
          onConfirm={launcher.confirmRecreate}
          onCancel={launcher.cancelRecreate}
        />
      )}
      {closing === null ? null : (
        <ConfirmDialog
          message={
            view.sessions.some(
              (candidate) => candidate.running && closing.sessions.includes(candidate.name),
            )
              ? t('workspace.hasARunningSessionCloseThe', { closing: tabLabel(closing) })
              : t('workspace.close3', { closing: tabLabel(closing) })
          }
          confirmLabel={t('workspace.close4', { closing: tabLabel(closing) })}
          onConfirm={confirmClose}
          onCancel={() => {
            setClosing(null)
          }}
        />
      )}
      {keeping === null ? null : (
        <ConfirmDialog
          message={t('workspace.closeOtherTabsAsk', { kept: tabLabel(keeping) })}
          confirmLabel={t('ui.closeOtherTabs')}
          onConfirm={confirmCloseOthers}
          onCancel={() => {
            setKeeping(null)
          }}
        />
      )}
      {closingSession === null ? null : (
        <ConfirmDialog
          message={t('workspace.isStillRunningCloseItAnd', {
            name: closingLabel,
          })}
          confirmLabel={t('workspace.close2', { name: closingLabel })}
          onConfirm={() => {
            closeSession(closingSession.name)
            navigateToWorkspace(closingSession.tabId)
            setClosingSession(null)
          }}
          onCancel={() => {
            setClosingSession(null)
          }}
        />
      )}
    </section>
  )
}

import type { WorkspaceTab } from '@workday/core'
import { Button } from '@heroui/react'
import { useEffect, useState } from 'react'
import { useAccess } from '../api/useMe.js'
import { openInVsCode } from '../api/workspaceApi.js'
import { ChangesView } from './ChangesView.js'
import { FilesView } from './FilesView.js'
import type { OpenFileRequest } from './fileLinks.js'
import { PaneTabs, readTab, writeTab, type LeftTab } from './paneTabs.js'
import { PaneToggleButton } from './PaneToggleButton.js'
import { PaneToolbarSlot } from './paneToolbar.js'
import type { PaneToggle } from './paneToggle.js'
import { TeamsView } from './teams/TeamsView.js'

interface LeftPaneProps {
  readonly tab: WorkspaceTab
  readonly session?: string | null // the Claude session shown beside it: a note on a diff goes there
  readonly teamsConversation: string | null // from the hash; opens the Teams view on it
  readonly toggle: PaneToggle // hides this pane, or brings Claude back
  readonly fileRequest?: OpenFileRequest | null // a file link from the chat: show it in Files
  readonly onPhoneChat?: (() => void) | undefined // a phone: the tab row also holds the chat, in place of the toggle
  readonly chatHidden?: boolean
  readonly onWide?: ((wide: boolean) => void) | undefined // hides Claude for a diff, or brings it back
  readonly headerEnd?: React.ReactNode // a phone: the ticket bar's button, at the end of the tab row
}

export function LeftPane({
  tab: workspaceTab,
  session = null,
  teamsConversation,
  toggle,
  chatHidden = false,
  onWide,
  fileRequest = null,
  onPhoneChat,
  headerEnd = null,
}: LeftPaneProps): React.JSX.Element {
  const tabId = workspaceTab.id
  const isTicket = workspaceTab.kind === 'ticket'
  // VS Code opens on the PC, so a phone gets no button for it.
  const remote = useAccess().mode === 'remote'
  const [tab, setShownTab] = useState<LeftTab>(() =>
    teamsConversation !== null && isTicket ? 'teams' : readTab(tabId, isTicket),
  )
  function setTab(next: LeftTab): void {
    writeTab(tabId, next)
    setShownTab(next)
  }
  const [viewPending, setViewPending] = useState(false)
  useEffect(() => {
    if (teamsConversation !== null && isTicket) {
      setTab('teams')
    }
  }, [teamsConversation, isTicket])
  // The shown view's buttons go into this row, so they take no row of their own.
  const [toolbarSlot, setToolbarSlot] = useState<HTMLElement | null>(null)
  const fileRequestId = fileRequest?.id
  useEffect(() => {
    if (fileRequestId !== undefined) {
      setTab('files')
    }
  }, [fileRequestId])
  return (
    <div
      className="flex min-h-0 min-w-0 flex-1 flex-col rounded-2xl bg-surface p-3 shadow-surface max-[719px]:p-2"
      data-testid="workspace-left"
    >
      <div className="flex flex-wrap items-center gap-1.5 pb-2" data-pane-header>
        <PaneTabs
          tabId={tabId}
          isTicket={isTicket}
          current={tab}
          withChat={onPhoneChat !== undefined}
          viewPending={viewPending}
          onPick={(pane) => {
            if (pane === 'chat') {
              onPhoneChat?.()
            } else {
              setTab(pane)
            }
          }}
        />
        {/* Right after the tabs, so it stays on their line when the view's buttons wrap below. */}
        {headerEnd}
        {isTicket || remote ? null : (
          <Button
            variant="secondary"
            onPress={() => {
              void openInVsCode(tabId)
            }}
          >
            VS Code
          </Button>
        )}
        {/* Stays on the tab line while 12rem are left (the conversation select truncates), else takes a line. */}
        <div ref={setToolbarSlot} className="flex min-w-0 flex-[1_1_12rem] items-center gap-1" />
        {onPhoneChat === undefined ? <PaneToggleButton toggle={toggle} /> : null}
      </div>
      <div
        className={`min-h-0 flex-1 ${tab === 'teams' ? 'overflow-auto pr-2 [scrollbar-gutter:stable]' : 'overflow-hidden'}`}
      >
        <PaneToolbarSlot.Provider value={toolbarSlot}>
          {tab === 'changes' ? (
            <ChangesView tabId={tabId} session={session} chatHidden={chatHidden} onWide={onWide} />
          ) : null}
          {tab === 'files' ? (
            <FilesView tabId={tabId} session={session} request={fileRequest} />
          ) : null}
          {tab === 'teams' ? (
            <TeamsView
              ticket={tabId}
              conversation={teamsConversation ?? ''}
              firstSession={workspaceTab.sessions[0] ?? tabId}
              visible
              onPendingChange={setViewPending}
            />
          ) : null}
        </PaneToolbarSlot.Provider>
      </div>
    </div>
  )
}

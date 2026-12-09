import type { WorkspaceTab } from '@workday/core'
import { Button } from '@heroui/react'
import { useEffect, useState } from 'react'
import { useAccess } from '../api/useMe.js'
import { openInVsCode } from '../api/workspaceApi.js'
import { ChangesView } from './ChangesView.js'
import { FilesView } from './FilesView.js'
import type { OpenFileRequest } from './fileLinks.js'
import { PaneTabs, readTab, writeTab, type LeftTab } from './paneTabs.js'
import type { PaneToggle } from './paneToggle.js'
import { TeamsView } from './teams/TeamsView.js'

interface LeftPaneProps {
  readonly tab: WorkspaceTab
  readonly teamsConversation: string | null // from the hash; opens the Teams view on it
  readonly toggle: PaneToggle // hides this pane, or brings Claude back
  readonly fileRequest?: OpenFileRequest | null // a file link from the chat: show it in Files
  readonly onPhoneChat?: (() => void) | undefined // a phone: the tab row also holds the chat, in place of the toggle
}

export function LeftPane({
  tab: workspaceTab,
  teamsConversation,
  toggle,
  fileRequest = null,
  onPhoneChat,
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
  const fileRequestId = fileRequest?.id
  useEffect(() => {
    if (fileRequestId !== undefined) {
      setTab('files')
    }
  }, [fileRequestId])
  return (
    <div
      className="flex min-h-0 min-w-0 flex-1 flex-col rounded-2xl bg-surface p-3 shadow-surface"
      data-testid="workspace-left"
    >
      <div className="flex flex-wrap items-center gap-1.5 pb-2">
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
        {isTicket || remote ? null : (
          <Button
            variant="secondary"
            size="sm"
            onPress={() => {
              void openInVsCode(tabId)
            }}
          >
            VS Code
          </Button>
        )}
        {onPhoneChat === undefined ? (
          <Button className="ml-auto" variant="secondary" size="sm" onPress={toggle.onPress}>
            {toggle.label}
          </Button>
        ) : null}
      </div>
      <div
        className={`min-h-0 flex-1 ${tab === 'teams' ? 'overflow-auto pr-2 [scrollbar-gutter:stable]' : 'overflow-hidden'}`}
      >
        {tab === 'changes' ? <ChangesView tabId={tabId} /> : null}
        {tab === 'files' ? <FilesView tabId={tabId} request={fileRequest} /> : null}
        {tab === 'teams' ? (
          <TeamsView
            ticket={tabId}
            conversation={teamsConversation ?? ''}
            firstSession={workspaceTab.sessions[0] ?? tabId}
            visible
            onPendingChange={setViewPending}
          />
        ) : null}
      </div>
    </div>
  )
}

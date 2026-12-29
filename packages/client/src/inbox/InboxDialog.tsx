import { Button, Modal } from '@heroui/react'
import { useQueryClient } from '@tanstack/react-query'
import type { ChatAnswer, ChatMessage } from '@workmate/core'
import { useState } from 'react'
import { queryKeys } from '../api/client.js'
import { useAccess } from '../api/useMe.js'
import { useSettings } from '../api/useSettings.js'
import { chatKey, useChat } from '../api/useWorkspace.js'
import { actionErrorText } from '../api/useWork.js'
import { answerRequest } from '../api/workspaceApi.js'
import { RequestRow } from '../autopilot/AutopilotDialog.js'
import { useAutopilotChoice } from '../autopilot/useAutopilotChoice.js'
import { t } from '../i18n.js'
import { navigateToWorkspace } from '../shell/pages.js'
import { SkeletonRows } from '../ui/Skeleton.js'
import { isCompactSummary } from '../workspace/chatMarkers.js'
import { ChatRequestCard } from '../workspace/ChatRequestCard.js'
import type { Waiting, WaitingSession } from './useWaiting.js'

// What the user last asked for, so the question can be answered without opening the chat.
function lastRequest(messages: readonly ChatMessage[]): string | null {
  return (
    messages.findLast(
      (message) => message.role === 'user' && !message.isImage && !isCompactSummary(message),
    )?.text ?? null
  )
}

function SessionItem({
  session,
  onOpen,
}: {
  readonly session: WaitingSession
  readonly onOpen: () => void
}): React.JSX.Element {
  const chat = useChat(session.name, true)
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const asked = lastRequest(chat.data?.messages ?? [])

  // The refetch shows the real state: an answered or stale request leaves the list.
  async function answer(id: string, response: ChatAnswer): Promise<void> {
    setBusy(true)
    setFailure(null)
    try {
      await answerRequest(session.name, id, response)
    } catch (error: unknown) {
      setFailure(actionErrorText(error))
    }
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: chatKey(session.name) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.workspace }),
    ])
    setBusy(false)
  }

  return (
    <li className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <h3 className="heading-card min-w-0 truncate">{session.label}</h3>
        <Button size="sm" variant="secondary" className="ml-auto shrink-0" onPress={onOpen}>
          {t('inbox.openChat')}
        </Button>
      </div>
      {asked === null ? null : <p className="line-clamp-2 text-sm text-muted">{asked}</p>}
      {chat.isError ? (
        <p role="alert" className="text-sm text-danger">
          {t('inbox.loadFailed')}
        </p>
      ) : chat.data === undefined ? (
        <SkeletonRows label={t('workspace.loadingTheConversation')} rows={2} />
      ) : (
        chat.data.requests.map((request) => (
          <ChatRequestCard
            key={request.id}
            request={request}
            busy={busy}
            onAnswer={(response) => {
              void answer(request.id, response)
            }}
          />
        ))
      )}
      {failure === null ? null : (
        <p role="alert" className="text-sm text-danger">
          {failure}
        </p>
      )}
    </li>
  )
}

// Every question, permission and plan of all tickets, and the agent's requests, answered in one place.
export function InboxDialog({
  waiting,
  onClose,
}: {
  readonly waiting: Waiting
  readonly onClose: () => void
}): React.JSX.Element {
  const access = useAccess()
  const timeZone = useSettings().data?.config.timeZone ?? 'UTC'
  const { choose, message } = useAutopilotChoice()
  return (
    <Modal.Backdrop
      isOpen
      onOpenChange={(open) => {
        if (!open) {
          onClose()
        }
      }}
    >
      <Modal.Container>
        <Modal.Dialog aria-label={t('inbox.title')} className="sm:max-w-2xl">
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>{t('inbox.title')}</Modal.Heading>
          </Modal.Header>
          <Modal.Body className="flex flex-col gap-5">
            {waiting.count === 0 ? (
              <p className="text-sm text-muted">{t('autopilot.nothingWaiting')}</p>
            ) : null}
            {waiting.sessions.length === 0 ? null : (
              <ul className="m-0 flex list-none flex-col gap-5 p-0">
                {waiting.sessions.map((session) => (
                  <SessionItem
                    key={session.name}
                    session={session}
                    onOpen={() => {
                      onClose()
                      navigateToWorkspace(session.tabId, session.name)
                    }}
                  />
                ))}
              </ul>
            )}
            {waiting.requests.length === 0 ? null : (
              <section aria-label={t('autopilot.title')} className="flex flex-col gap-2">
                <h3 className="heading-card">{t('autopilot.title')}</h3>
                <ul className="m-0 flex list-none flex-col gap-2 p-0">
                  {waiting.requests.map((request) => (
                    <RequestRow
                      key={request.id}
                      request={request}
                      timeZone={timeZone}
                      canAct={access.canAct('board')}
                      onChoose={choose}
                    />
                  ))}
                </ul>
              </section>
            )}
            {message === null ? null : (
              <p role="alert" className="text-sm text-danger">
                {message}
              </p>
            )}
          </Modal.Body>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  )
}

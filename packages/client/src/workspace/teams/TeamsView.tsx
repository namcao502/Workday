import { ArrowsRotateRight, ArrowUpRightFromSquare } from '@gravity-ui/icons'
import { Button, Spinner } from '@heroui/react'
import { useQueryClient } from '@tanstack/react-query'
import { paragraphsFromText, type ChatView as ChatData, type TeamsMessage } from '@workmate/core'
import { useEffect, useState } from 'react'
import {
  deleteMessage,
  handOffMessage,
  reactToMessage,
  teamsSignIn,
  type TeamsWrite,
} from '../../api/teamsApi.js'
import { actionErrorText } from '../../api/useWork.js'
import { useSettings } from '../../api/useSettings.js'
import { chatKey } from '../../api/useWorkspace.js'
import { errorText } from '../../errors.js'
import { formatShortDate, getLanguage, t } from '../../i18n.js'
import { FindablePane } from '../../ui/FindablePane.js'
import { PaneToolbar } from '../paneToolbar.js'
import { Tip } from '../../ui/Tip.js'
import { offerUndo } from '../../ui/undo.js'
import {
  composeLabel,
  ConversationSelect,
  optionsOf,
  shownConversationId,
  StatePanel,
} from './TeamsPanels.js'
import { ReviewNudgeCard } from './ReviewNudgeCard.js'
import { TeamsReplyCard } from './TeamsReplyCard.js'
import { TeamsEditBox, TeamsReplyBox, type LoadedReply } from './TeamsComposeParts.js'
import { addEcho, dropEchoes, newestUserId } from '../promptEchoes.js'
import { TeamsAnalysisPanel } from './TeamsAnalysisPanel.js'
import { TeamsPostCard } from './TeamsPostCard.js'
import { teamsDrafts, teamsEditing } from './teamsDrafts.js'
import { outcomeOf, type SendAction } from './teamsSend.js'
import { TeamsThread } from './TeamsThread.js'
import { useMarkTeamsSeen, useTeamsRead } from './useTeams.js'
import { SkeletonMessages } from '../../ui/SkeletonLayouts.js'

// "Name is waiting since 3:05 PM" while the newest message is someone else's.
function waitingLineOf(
  last: TeamsMessage | undefined,
  myId: string,
  timeZone: string,
): string | null {
  if (last === undefined || last.senderId.toLowerCase() === myId.toLowerCase()) {
    return null
  }
  const at = new Date(last.sentAt)
  const language = getLanguage()
  const when = formatShortDate(at, language, timeZone)
  return t('teams.isWaitingSince', { senderName: last.senderName, when })
}

export interface TeamsViewProps {
  readonly ticket: string
  readonly conversation: string // '' = the default conversation
  readonly firstSession: string
  readonly visible: boolean
  readonly onPendingChange?: (pending: boolean) => void // the dot of the Teams tab
  readonly onAsked?: (() => void) | undefined // Claude got a message to look into; a phone goes to the chat
}

export function TeamsView({
  ticket,
  conversation,
  firstSession,
  visible,
  onPendingChange,
  onAsked,
}: TeamsViewProps): React.JSX.Element {
  const queryClient = useQueryClient()
  const timeZone = useSettings().data?.config.timeZone ?? 'UTC'
  const [selected, setSelected] = useState(conversation)
  const [writing, setWriting] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [editingId, setEditingId] = useState(() => teamsEditing.read(ticket))
  const [loadedReply, setLoadedReply] = useState<LoadedReply | null>(null)
  const { data: view, isError, isFetching } = useTeamsRead(ticket, selected, { visible, writing })
  useMarkTeamsSeen(ticket, view, visible)
  const replyKey = view?.state === 'thread' ? `${ticket}:${view.conversationId}:reply` : null
  const hasPending = view !== undefined && view.pending.length !== 0
  useEffect(() => {
    onPendingChange?.(hasPending)
  }, [hasPending, onPendingChange])

  // A notice pointing at another conversation changes the prop while the view stays mounted.
  useEffect(() => {
    setSelected(conversation)
  }, [conversation])

  // It takes the place of the text typed so far, and is kept like typed text; Undo brings the typed text back.
  function loadReply(html: string, mentions: LoadedReply['mentions']): void {
    if (replyKey !== null) {
      const typed = teamsDrafts.read(replyKey)
      if (typed !== null) {
        offerUndo(t('teams.replyReplaced'), () => {
          teamsDrafts.keep(replyKey, typed)
          setLoadedReply((current) => ({
            id: (current?.id ?? 0) + 1,
            html: typed.html,
            mentions: typed.mentions,
          }))
          return Promise.resolve()
        })
      }
      teamsDrafts.keep(replyKey, { html, mentions, subject: '', images: [], files: [] })
    }
    setLoadedReply((current) => ({ id: (current?.id ?? 0) + 1, html, mentions }))
  }

  // True when the write went through.
  async function run(action: () => Promise<TeamsWrite>): Promise<boolean> {
    setWriting(true)
    setProblem(null)
    let succeeded = false
    try {
      const result = await action()
      succeeded = result.ok
      if (!result.ok) {
        setProblem(errorText(result.error))
      }
      await queryClient.invalidateQueries({ queryKey: ['teams', ticket] })
    } catch (error: unknown) {
      setProblem(actionErrorText(error))
    } finally {
      setWriting(false)
    }
    return succeeded
  }

  // A composer send: the thread reads again afterwards. A lost connection counts as uncertain.
  const send: SendAction = async (action) => {
    setWriting(true)
    try {
      const result = await action()
      await queryClient.invalidateQueries({ queryKey: ['teams', ticket] })
      return outcomeOf(result)
    } catch (error: unknown) {
      return {
        ok: false,
        message: actionErrorText(error),
        uncertain: true,
      }
    } finally {
      setWriting(false)
    }
  }

  if (view === undefined) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        {isError ? (
          <p className="py-2 text-sm text-danger">{t('teams.couldNotReadTeams')}</p>
        ) : (
          <div className="py-2">
            <SkeletonMessages label={t('teams.loading')} />
          </div>
        )}
      </div>
    )
  }
  const options = optionsOf(view)
  const id = shownConversationId(view)
  const label = composeLabel(
    view,
    options.find((option) => option.id === id),
  )

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* In the pane's tab row, next to Changes / Files / Teams, so the thread gets that line. */}
      <PaneToolbar>
        {options.length === 0 ? null : (
          <ConversationSelect
            options={options}
            value={id}
            pending={view.pending}
            onChange={setSelected}
          />
        )}
        {/* Icons with their names, so a phone keeps them beside the conversation on one row. */}
        {view.state === 'thread' ? (
          <Tip className="shrink-0" content={t('teams.openInTeams')}>
            <Button
              isIconOnly
              variant="secondary"
              aria-label={t('teams.openInTeams')}
              onPress={() => {
                window.open(view.deepLink, '_blank', 'noopener')
              }}
            >
              <ArrowUpRightFromSquare />
            </Button>
          </Tip>
        ) : null}
        <Tip className="shrink-0" content={t('teams.refresh')}>
          <Button
            isIconOnly
            variant="secondary"
            aria-label={t('teams.refresh')}
            onPress={() => {
              void queryClient.invalidateQueries({ queryKey: ['teams', ticket] })
            }}
          >
            <ArrowsRotateRight />
          </Button>
        </Tip>
        {/* A fixed-size slot beside Refresh: the 10 s background read must not change the header's layout. */}
        <span className="flex size-5 flex-none items-center justify-center" role="status">
          {isFetching ? <Spinner size="sm" aria-label={t('teams.reading')} /> : null}
        </span>
      </PaneToolbar>
      {problem === null ? null : (
        <p className="m-0 py-1 text-sm text-danger" role="alert">
          {problem}
        </p>
      )}
      <StatePanel
        view={view}
        writing={writing}
        onSignIn={() => {
          void run(teamsSignIn)
        }}
      />
      {view.state === 'thread' ? (
        // Ctrl+F finds in the thread like in a file; the thread scrolls itself to keep the newest in view.
        <div className="flex min-h-10 flex-1 flex-col">
          <FindablePane scrolls={false}>
            <TeamsThread
              thread={view.thread}
              myId={view.myId}
              timeZone={timeZone}
              locked={writing}
              editingId={editingId}
              renderEditor={(message) => (
                <TeamsEditBox
                  ticket={ticket}
                  conversationId={view.conversationId}
                  message={message}
                  isRoot={message.id === view.thread.rootId && !view.thread.isChat}
                  people={view.people}
                  locked={writing}
                  send={send}
                  onClose={() => {
                    teamsEditing.forget(ticket)
                    setEditingId(null)
                  }}
                />
              )}
              onReact={(message, key) => {
                void run(() => reactToMessage(ticket, view.conversationId, message.id, key))
              }}
              onAskClaude={(message) => {
                // The task file and the line to Claude take a moment; the chat shows the ask at once.
                const sessionChat = queryClient.getQueryData<ChatData>(chatKey(firstSession))
                addEcho(
                  firstSession,
                  t('teams.lookIntoTheTeamsMessageFrom', { senderName: message.senderName }),
                  sessionChat === undefined ? null : newestUserId(sessionChat.messages),
                )
                void run(() =>
                  handOffMessage(ticket, view.conversationId, message.id, firstSession),
                ).then((ok) => {
                  if (ok) {
                    onAsked?.()
                  } else {
                    dropEchoes(firstSession)
                  }
                })
              }}
              onEdit={(message) => {
                teamsEditing.keep(ticket, message.id)
                setEditingId(message.id)
              }}
              onDelete={(message) => {
                void run(() => deleteMessage(ticket, view.conversationId, message.id))
              }}
            />
          </FindablePane>
        </div>
      ) : null}
      {view.state === 'thread' ? (
        // The reply box always shows whole. What helps to write it gives way first: it scrolls in at most 40% of the pane.
        <div
          className="flex max-h-[40%] min-h-0 flex-col gap-2 overflow-y-auto pt-2 pr-1"
          data-testid="teams-helpers"
        >
          <TeamsAnalysisPanel
            ticket={ticket}
            conversationId={view.conversationId}
            lastMessageId={view.thread.messages.at(-1)?.id ?? ''}
            session={firstSession}
            waitingLine={waitingLineOf(view.thread.messages.at(-1), view.myId, timeZone)}
            onUseReply={(text) => {
              loadReply(paragraphsFromText(text), [])
            }}
          />
          {view.bugReplies.map((reply) => (
            <TeamsReplyCard
              key={reply.fix.bugKey}
              title={t('teams.answerQcFor', { bugKey: reply.fix.bugKey })}
              html={reply.replyHtml}
              testId="teams-bug-reply"
              locked={writing}
              onUse={() => {
                loadReply(reply.replyHtml, reply.mentions)
              }}
            />
          ))}
          <ReviewNudgeCard
            ticket={ticket}
            people={view.people}
            locked={writing}
            onUse={(nudge) => {
              loadReply(nudge.html, nudge.mentions)
            }}
            onProblem={setProblem}
          />
        </div>
      ) : null}
      {view.state === 'thread' ? (
        <div className="flex shrink-0 flex-col gap-2 py-2" data-testid="teams-compose-slot">
          <TeamsReplyBox
            ticket={ticket}
            conversationId={view.conversationId}
            rootId={view.thread.isChat ? null : view.thread.rootId}
            people={view.people}
            label={label}
            locked={writing}
            send={send}
            {...(replyKey === null ? {} : { draftKey: replyKey })}
            loaded={loadedReply}
          />
        </div>
      ) : null}
      {view.state === 'notPosted' ? (
        <div className="flex min-h-0 flex-1 flex-col py-2" data-testid="teams-compose-slot">
          {/* Keyed by channel: the Database Review channel has its own draft, and text typed for one stays there. */}
          <TeamsPostCard
            key={view.channelId}
            ticket={ticket}
            view={view}
            label={label}
            locked={writing}
            send={send}
          />
        </div>
      ) : null}
    </div>
  )
}

import { ArrowDown, Sliders } from '@gravity-ui/icons'
import { Button } from '@heroui/react'
import { useQueryClient } from '@tanstack/react-query'
import type { ChatAnswer, ChatMessage, WaitingPrompt } from '@workmate/core'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { chatKey, useChat, useRefreshFilesAfterTurn } from '../api/useWorkspace.js'
import { actionErrorText } from '../api/useWork.js'
import {
  answerRequest,
  askAgain,
  holdWaiting,
  rewindFiles,
  sendPrompt,
  sendWaitingNow,
  stopBackground,
  takeWaiting,
} from '../api/workspaceApi.js'
import { Tip } from '../ui/Tip.js'
import { t } from '../i18n.js'
import { useNarrow } from '../shell/useNarrow.js'
import { ConfirmDialog } from '../ui/ConfirmDialog.js'
import { QUOTE_EVENT } from '../ui/contextMenuActions.js'
import { ChatFileLinks } from './chatFileLinks.js'
import { CompactDialog, LONG_CHAT_TOKENS } from './CompactDialog.js'
import { RewindCard, type RewindState } from './RewindCard.js'
import { AsidePanel } from './AsidePanel.js'
import { askBeside, isAsideKey, setAsideOpen, toggleAside } from './asideStore.js'
import { ChatComposer, type ChatQuoteRequest } from './ChatComposer.js'
import { addNote } from './chatNotes.js'
import { SelectionQuote } from './SelectionQuote.js'
import { useEarlierMessages } from './useEarlierMessages.js'
import { SessionDialog } from './SessionDialog.js'
import { SessionBranch, SessionModel } from './SessionStatus.js'
import { WaitingList, type WaitingAction } from './WaitingList.js'
import { WorkStatus } from './WorkStatus.js'
import { ChatRequestCard } from './ChatRequestCard.js'
import { USER_BUBBLE } from './ChatRows.js'
import { ChatTasks } from './ChatTasks.js'
import { chatItems, taskOutcome } from './taskModel.js'
import {
  addEcho,
  consumeEchoes,
  dropEcho,
  dropEchoes,
  newestUserId,
  pendingEchoes,
  useEchoes,
} from './promptEchoes.js'
import { SkeletonChat } from '../ui/SkeletonLayouts.js'

const BOTTOM_SLACK_PX = 24
const NO_MESSAGES: readonly ChatMessage[] = []

// Without the prompts the waiting list shows: each takes one echo of its text away.
function withoutWaiting(
  echoed: readonly string[],
  waiting: readonly WaitingPrompt[],
): readonly string[] {
  return waiting.reduce<readonly string[]>((left, { text }) => {
    const at = left.indexOf(text)
    return at === -1 ? left : left.toSpliced(at, 1)
  }, echoed)
}

// The user's own prompts, oldest first, without the repeats of a row that was sent twice in a row.
function userPrompts(messages: readonly ChatMessage[]): readonly string[] {
  const prompts: string[] = []
  for (const message of messages) {
    const text = message.role === 'user' ? (message.text ?? '').trim() : ''
    if (text !== '' && prompts.at(-1) !== text) {
      prompts.push(text)
    }
  }
  return prompts
}

// The width a line still reads well at; a wider table or code block scrolls inside it.
const COLUMN = 'mx-auto w-full max-w-[900px]'

interface ChatViewProps {
  readonly session: string
  readonly tabId: string // the files the @ menu lists belong to the tab
  readonly shown?: boolean // false: stay mounted, do not fetch
}

// One session: mode / model / status header, the transcript, open requests and the composer. Memoized: every open session stays
// mounted, and a tab switch must redraw only the one left and the one shown.
export const ChatView = memo(function ChatView({
  session,
  tabId,
  shown = true,
}: ChatViewProps): React.JSX.Element {
  const chat = useChat(session, shown)
  const narrow = useNarrow()
  const queryClient = useQueryClient()
  const [answering, setAnswering] = useState(false)
  const [answerError, setAnswerError] = useState<{
    readonly id: string
    readonly text: string
  } | null>(null)
  const [rewind, setRewind] = useState<RewindState | null>(null)
  const queued = useEchoes(session)
  const listRef = useRef<HTMLDivElement>(null)
  const boxHolder = useRef<HTMLDivElement>(null)
  const atBottom = useRef(true)
  const [awayFromBottom, setAwayFromBottom] = useState(false)
  const messages = chat.data?.messages
  const earlier = useEarlierMessages(session, chat.data, listRef)
  const requests = chat.data?.requests
  const waiting = chat.data?.waiting ?? []
  const echoed = withoutWaiting(pendingEchoes(queued, messages ?? []), waiting)
  const [changing, setChanging] = useState(false)
  const prompts = useMemo(() => userPrompts(messages ?? []), [messages])
  const working = chat.data?.working === true
  // A sent prompt the transcript lacks, after a finished answer: Claude works on that one, not on the last shown.
  const startingNext = useMemo(() => {
    const last = chatItems(messages ?? []).at(-1)
    return echoed.length !== 0 && (last?.kind !== 'task' || taskOutcome(last.replies) !== 'open')
  }, [messages, echoed.length])
  useRefreshFilesAfterTurn(tabId, working)
  const [quote, setQuote] = useState<ChatQuoteRequest | null>(null)
  const [infoOpen, setInfoOpen] = useState(false)
  const [confirmingClear, setConfirmingClear] = useState(false)
  const [compacting, setCompacting] = useState(false)
  const [commandError, setCommandError] = useState<string | null>(null)
  const background = chat.data?.background ?? []
  const stopHooks = chat.data?.stopHooks ?? 0
  const updatingTo = chat.data?.updatingTo ?? null
  const running = chat.data?.running === true
  const tokens = chat.data?.contextTokens ?? null
  const empty = chat.data !== undefined && messages?.length === 0 && (requests?.length ?? 0) === 0
  // History is shown from the session's transcript even before Claude is started; the first prompt resumes it.
  const resumable = chat.data !== undefined && !running && (messages?.length ?? 0) !== 0

  const longChatShown = !working && rewind === null && tokens !== null && tokens >= LONG_CHAT_TOKENS

  const longTokens = String(Math.round((tokens ?? 0) / 1000))
  // A card waiting for an answer, the hooks and an update say on their own what the turn waits for.
  const statusShown =
    working && stopHooks === 0 && updatingTo === null && (requests ?? []).length === 0

  function openInfo(): void {
    setInfoOpen(true)
  }
  const settingsButton =
    chat.data === undefined ? null : (
      <Tip className="flex" content={t('workspace.sessionSettings')}>
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          aria-label={t('workspace.sessionSettings')}
          onPress={openInfo}
        >
          <Sliders width={16} height={16} aria-hidden="true" />
        </Button>
      </Tip>
    )

  // The right-click menu's Quote in reply on one of this chat's messages.
  useEffect(() => {
    function onQuote(event: Event): void {
      const list = listRef.current
      if (
        event instanceof CustomEvent &&
        typeof event.detail === 'string' &&
        event.target instanceof Node &&
        list?.contains(event.target) === true
      ) {
        const text: string = event.detail
        setQuote((last) => ({ text, id: (last?.id ?? 0) + 1 }))
      }
    }
    window.addEventListener(QUOTE_EVENT, onQuote)
    return () => {
      window.removeEventListener(QUOTE_EVENT, onQuote)
    }
  }, [])

  useEffect(() => {
    if (!shown) {
      return undefined
    }
    function onKeyDown(event: KeyboardEvent): void {
      if (isAsideKey(event)) {
        event.preventDefault()
        toggleAside(session)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [shown, session])

  // Stick to the bottom only while the reader is there.
  useLayoutEffect(() => {
    const list = listRef.current
    if (list !== null && atBottom.current) {
      list.scrollTop = list.scrollHeight
    }
  }, [messages, working, requests, shown, echoed.length, answerError])

  function noteScroll(list: HTMLElement): void {
    // A hidden list reports 0 for everything: that says nothing about where the reader was.
    if (list.clientHeight === 0) {
      return
    }
    atBottom.current = list.scrollHeight - list.scrollTop - list.clientHeight < BOTTOM_SLACK_PX
    setAwayFromBottom(!atBottom.current)
  }

  // Keeps a reader at the bottom there when the list shrinks (the status line, a taller input) or its rows grow
  // after they were laid out (the web font).
  useEffect(() => {
    const list = listRef.current
    if (list === null || typeof ResizeObserver === 'undefined') {
      return undefined
    }
    const observer = new ResizeObserver(() => {
      if (atBottom.current) {
        list.scrollTop = list.scrollHeight
      }
    })
    observer.observe(list)
    if (list.firstElementChild !== null) {
      observer.observe(list.firstElementChild)
    }
    return () => {
      observer.disconnect()
    }
  }, [])

  // The transcript took over the echoes its new user rows stand for; only the shown, loaded chat decides.
  useEffect(() => {
    if (shown && messages !== undefined && queued !== null) {
      consumeEchoes(session, messages)
    }
  }, [shown, messages, queued, session])

  // The list follows again: what is sent, or asked for, belongs on screen.
  function followNewest(): void {
    const list = listRef.current
    atBottom.current = true
    setAwayFromBottom(false)
    if (list !== null) {
      list.scrollTop = list.scrollHeight
    }
  }

  // Compact and Clear go out as the typed commands would, echoed in the chat like any prompt.
  function sendCommand(command: string): void {
    setCommandError(null)
    followNewest()
    addEcho(session, command, messages === undefined ? null : newestUserId(messages))
    sendPrompt(session, command).catch((error: unknown) => {
      dropEchoes(session)
      setCommandError(actionErrorText(error))
    })
  }

  async function changeWaiting(prompt: WaitingPrompt, action: WaitingAction): Promise<void> {
    setCommandError(null)
    setChanging(true)
    try {
      if (action === 'now') {
        await sendWaitingNow(session, prompt.id)
      } else if (action === 'hold') {
        await holdWaiting(session, prompt.id)
        dropEcho(session, prompt.text)
      } else {
        const taken = await takeWaiting(session, prompt.id)
        dropEcho(session, prompt.text)
        if (action === 'edit') {
          setQuote((last) => ({ ...taken, id: (last?.id ?? 0) + 1, asked: true }))
        }
      }
    } catch (error: unknown) {
      setCommandError(actionErrorText(error))
    }
    await queryClient.invalidateQueries({ queryKey: chatKey(session) })
    setChanging(false)
  }

  // The refetch shows the real state: a stale request card disappears, and its error with it.
  async function settle(id: string, action: () => Promise<void>): Promise<void> {
    setAnswerError(null)
    try {
      await action()
    } catch (error: unknown) {
      setAnswerError({ id, text: actionErrorText(error) })
    }
    await queryClient.invalidateQueries({ queryKey: chatKey(session) })
  }

  // Previews the rewind first; the files are only touched after the user confirms.
  const startRewind = useCallback(
    (uuid: string): void => {
      setRewind({ uuid, preview: null, failed: false, busy: true })
      void rewindFiles(session, uuid, true)
        .then((preview) => {
          setRewind({ uuid, preview, failed: false, busy: false })
        })
        .catch(() => {
          setRewind({ uuid, preview: null, failed: true, busy: false })
        })
    },
    [session],
  )

  // Puts the files back; false, with the reason in the card, when it could not.
  async function putFilesBack(uuid: string): Promise<boolean> {
    try {
      const done = await rewindFiles(session, uuid, false)
      if (!done.canRewind) {
        setRewind({ uuid, preview: done, failed: false, busy: false })
      }
      return done.canRewind
    } catch {
      setRewind({ uuid, preview: null, failed: true, busy: false })
      return false
    }
  }

  async function goBack(chatToo: boolean): Promise<void> {
    if (rewind === null) {
      return
    }
    const { uuid, preview } = rewind
    setRewind({ ...rewind, busy: true })
    setCommandError(null)
    const hasFiles = preview !== null && preview.canRewind && preview.files !== 0
    if (hasFiles && !(await putFilesBack(uuid))) {
      return
    }
    if (chatToo) {
      const asked = (messages ?? [])
        .filter((message) => message.uuid === uuid && message.role === 'user' && !message.isImage)
        .map((message) => message.text ?? '')
        .join('\n')
      try {
        await askAgain(session, uuid)
        setQuote((last) => ({ text: asked, id: (last?.id ?? 0) + 1, asked: true }))
      } catch (error: unknown) {
        setCommandError(actionErrorText(error))
      }
      await queryClient.invalidateQueries({ queryKey: chatKey(session) })
    }
    setRewind(null)
  }

  function answer(id: string, response: ChatAnswer): void {
    setAnswering(true)
    void settle(id, () => answerRequest(session, id, response)).finally(() => {
      setAnswering(false)
    })
  }

  return (
    <ChatFileLinks tabId={tabId}>
      <div className="flex h-full min-h-0 w-full flex-col">
        <div className="relative flex min-h-0 flex-1 flex-col">
          <div
            ref={listRef}
            data-testid="chat-list"
            className="flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden px-3 py-2 [scrollbar-gutter:stable_both-edges] max-[719px]:px-1"
            onScroll={(event) => {
              noteScroll(event.currentTarget)
            }}
            // Opening a block's steps leaves the bottom without a scroll; noted, or the next row would pull them away.
            onClick={(event) => {
              const list = event.currentTarget
              requestAnimationFrame(() => {
                noteScroll(list)
              })
            }}
          >
            <div className={`flex min-h-full shrink-0 flex-col gap-1 ${COLUMN}`}>
              {earlier.hasMore ? (
                <div className="flex flex-col items-center gap-1 py-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    isPending={earlier.loading}
                    onPress={() => void earlier.load()}
                  >
                    {t('workspace.showEarlierMessages')}
                  </Button>
                  {earlier.error === null ? null : (
                    <p role="alert" className="text-xs text-danger">
                      {earlier.error}
                    </p>
                  )}
                </div>
              ) : null}
              {chat.data === undefined ? (
                <SkeletonChat label={t('workspace.loadingTheConversation')} />
              ) : null}
              {empty ? (
                <p className="m-auto max-w-sm text-center text-sm text-muted" role="status">
                  {running
                    ? t('workspace.claudeIsStarting')
                    : t('workspace.noConversationYetSendAMessage')}
                </p>
              ) : null}
              <ChatTasks
                session={session}
                messages={earlier.messages}
                live={(working || (requests ?? []).length !== 0) && !startingNext}
                statusBelow={statusShown}
                {...(running && !working ? { onRewind: startRewind } : {})}
              />
              {echoed.map((text, index) => (
                <div
                  key={`echo-${String(index)}-${text}`}
                  className={`my-1 shrink-0 self-end ${USER_BUBBLE}`}
                >
                  {text}
                </div>
              ))}
              {statusShown ? (
                <WorkStatus messages={messages ?? NO_MESSAGES} waiting={startingNext} />
              ) : null}
              {resumable && !longChatShown ? (
                <p className="px-3 text-center text-xs text-muted" role="status">
                  {t('workspace.thisIsTheHistoryOfAn')}
                </p>
              ) : null}
              {(requests ?? []).map((request) => (
                <div key={request.id} className="flex flex-col gap-1">
                  <ChatRequestCard
                    request={request}
                    busy={answering}
                    onAnswer={(response) => {
                      answer(request.id, response)
                    }}
                  />
                  {answerError?.id === request.id ? (
                    <p role="alert" className="px-1 text-sm text-danger">
                      {answerError.text}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
          {awayFromBottom ? (
            (requests ?? []).length === 0 ? (
              <Button
                isIconOnly
                size="sm"
                variant="secondary"
                className="absolute bottom-3 right-4 rounded-full shadow-overlay"
                aria-label={t('workspace.goToTheLatestMessage')}
                onPress={followNewest}
              >
                <ArrowDown />
              </Button>
            ) : (
              // The card is below what is on screen; an arrow alone would not say that Claude has stopped for it.
              <Button
                size="sm"
                variant="primary"
                className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full shadow-overlay"
                onPress={followNewest}
              >
                <ArrowDown aria-hidden="true" />
                {t('workspace.claudeIsWaitingForYou')}
              </Button>
            )
          ) : null}
        </div>
        <div className="shrink-0 px-3 max-[719px]:px-1">
          <div className={`flex flex-col ${COLUMN}`}>
            {rewind === null ? null : (
              <RewindCard
                rewind={rewind}
                onFilesOnly={() => void goBack(false)}
                onAskAgain={() => void goBack(true)}
                onCancel={() => {
                  setRewind(null)
                }}
              />
            )}
            {/* The reply is done but the turn waits for the Stop hooks (typecheck, backups); say so, or the spinner looks stuck. */}
            {working && stopHooks !== 0 ? (
              <div
                role="status"
                className="flex min-w-0 items-center gap-2 px-3 pb-1 text-xs text-muted"
              >
                <span className="truncate">
                  {t('workspace.runningStopHooks', { count: String(stopHooks) })}
                </span>
              </div>
            ) : null}
            {updatingTo === null ? null : (
              <div
                role="status"
                className="flex min-w-0 items-center gap-2 px-3 pb-1 text-xs text-muted"
              >
                <span className="truncate">
                  {t('workspace.updatingClaude', { version: updatingTo })}
                </span>
              </div>
            )}
            {/* The turn can end while a subagent or shell it started keeps going; name it. */}
            {working || background.length === 0 ? null : (
              <div
                role="status"
                aria-label={t('workspace.runningInTheBackground')}
                className="flex min-w-0 items-center gap-2 px-3 pb-1 text-xs text-muted"
              >
                <span className="truncate">
                  {t('workspace.runningInTheBackground')}: {background.join(', ')}
                </span>
                {/* The turn's Stop is gone once it ended; this ends what it left running. */}
                <Button
                  size="sm"
                  variant="danger"
                  className="h-6 shrink-0 px-2 text-xs"
                  aria-label={t('workspace.stopTheBackgroundTasks')}
                  onPress={() => {
                    setCommandError(null)
                    stopBackground(session).catch((error: unknown) => {
                      setCommandError(actionErrorText(error))
                    })
                  }}
                >
                  {t('workspace.stop')}
                </Button>
              </div>
            )}
            <WaitingList
              waiting={waiting}
              busy={changing}
              onAction={(prompt, action) => void changeWaiting(prompt, action)}
            />
            {commandError === null ? null : (
              <p role="alert" className="px-3 pb-1 text-xs text-danger">
                {commandError}
              </p>
            )}
            {infoOpen && chat.data !== undefined ? (
              <SessionDialog
                session={session}
                chat={chat.data}
                onClose={() => {
                  setInfoOpen(false)
                }}
                // One dialog at a time: the question takes this one's place.
                onCompact={() => {
                  setInfoOpen(false)
                  setCompacting(true)
                }}
                onClear={() => {
                  setInfoOpen(false)
                  setConfirmingClear(true)
                }}
                onAside={() => {
                  setInfoOpen(false)
                  setAsideOpen(session, true)
                }}
                onCommand={(name) => {
                  setInfoOpen(false)
                  setQuote((last) => ({
                    text: `/${name} `,
                    id: (last?.id ?? 0) + 1,
                    command: true,
                  }))
                }}
              />
            ) : null}
            {compacting ? (
              <CompactDialog
                onCompact={(command) => {
                  setCompacting(false)
                  sendCommand(command)
                }}
                onCancel={() => {
                  setCompacting(false)
                }}
              />
            ) : null}
            {confirmingClear ? (
              <ConfirmDialog
                message={t('workspace.clearChatQuestion')}
                confirmLabel={t('workspace.clearChatConfirm')}
                onConfirm={() => {
                  setConfirmingClear(false)
                  sendCommand('/clear')
                }}
                onCancel={() => {
                  setConfirmingClear(false)
                }}
              />
            ) : null}
            <SelectionQuote
              scope={session}
              list={listRef}
              onQuote={(text) => {
                setQuote((last) => ({ text, id: (last?.id ?? 0) + 1 }))
              }}
              onNote={(note) => {
                addNote(session, note)
              }}
            />
            <AsidePanel
              session={session}
              onUse={(text) => {
                setQuote((last) => ({ text, id: (last?.id ?? 0) + 1 }))
              }}
              onClosed={() => {
                boxHolder.current?.querySelector('textarea')?.focus()
              }}
            />
            <div ref={boxHolder} className="contents">
              <ChatComposer
                onAside={(question) => {
                  if (question === '') {
                    setAsideOpen(session, true)
                  } else {
                    void askBeside(session, question)
                  }
                }}
                quote={quote}
                session={session}
                tabId={tabId}
                commands={chat.data?.catalog?.commands ?? []}
                working={working}
                history={prompts}
                start={
                  <>
                    {settingsButton}
                    {longChatShown ? (
                      <Tip
                        className="flex min-w-0"
                        content={t('workspace.chatIsLong', { tokens: longTokens })}
                      >
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 min-w-0 truncate bg-warning-soft px-2 text-xs font-normal text-warning"
                          onPress={() => {
                            setCompacting(true)
                          }}
                        >
                          {t('workspace.longChatCompact', { tokens: longTokens })}
                        </Button>
                      </Tip>
                    ) : null}
                    {/* A phone keeps the row for the buttons; the settings have all of it. */}
                    {narrow || chat.data === undefined ? null : (
                      <SessionBranch chat={chat.data} onDetails={openInfo} />
                    )}
                  </>
                }
                end={
                  narrow || chat.data === undefined ? null : (
                    <SessionModel session={session} chat={chat.data} onDetails={openInfo} />
                  )
                }
                onSending={(text) => {
                  followNewest()
                  addEcho(session, text, messages === undefined ? null : newestUserId(messages))
                }}
                onSendFailed={() => {
                  dropEchoes(session)
                }}
              />
            </div>
          </div>
        </div>
      </div>
    </ChatFileLinks>
  )
})

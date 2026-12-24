import { ArrowDown, Cpu } from '@gravity-ui/icons'
import { Button, Chip, CloseButton, Dropdown, Popover } from '@heroui/react'
import { useQueryClient } from '@tanstack/react-query'
import type { AgentModel, ChatAnswer, ChatMessage } from '@workday/core'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { chatKey, useChat, useRefreshFilesAfterTurn } from '../api/useWorkspace.js'
import { actionErrorText } from '../api/useWork.js'
import {
  answerRequest,
  askAgain,
  rewindFiles,
  sendPrompt,
  setSessionModel,
  stopBackground,
} from '../api/workspaceApi.js'
import { t } from '../i18n.js'
import { ConfirmDialog } from '../ui/ConfirmDialog.js'
import { QUOTE_EVENT } from '../ui/contextMenuActions.js'
import { ChatFileLinks } from './chatFileLinks.js'
import { CompactDialog, LONG_CHAT_TOKENS } from './CompactDialog.js'
import { RewindCard, type RewindState } from './RewindCard.js'
import { BranchStatus, ChangedLines } from './BranchStatus.js'
import { ChatComposer, type ChatQuoteRequest } from './ChatComposer.js'
import { addNote } from './chatNotes.js'
import { SelectionQuote } from './SelectionQuote.js'
import { SessionUsage } from './SessionUsage.js'
import { WorkStatus } from './WorkStatus.js'
import { ChatRequestCard } from './ChatRequestCard.js'
import { ChatTasks } from './ChatTasks.js'
import { chatItems, taskOutcome } from './taskModel.js'
import {
  addEcho,
  consumeEchoes,
  dropEchoes,
  newestUserId,
  pendingEchoes,
  useEchoes,
} from './promptEchoes.js'
import { SkeletonChat } from '../ui/SkeletonLayouts.js'
import { Tip } from '../ui/Tip.js'

const BOTTOM_SLACK_PX = 24
// One group of the session popup, ruled off from the one above.
const INFO_GROUP = 'w-full border-t border-separator pt-2'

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

interface ModelPickerProps {
  readonly session: string
  readonly model: string
  readonly models: readonly AgentModel[]
  readonly disabled: boolean
}

// The model name; a menu to switch it once the session has reported what it offers.
function ModelPicker({ session, model, models, disabled }: ModelPickerProps): React.JSX.Element {
  const queryClient = useQueryClient()
  const name = <span className="font-semibold text-accent">{model}</span>
  if (models.length === 0) {
    return name
  }
  return (
    <Dropdown>
      <Button
        size="sm"
        variant="secondary"
        aria-label={t('workspace.switchModel')}
        isDisabled={disabled}
      >
        {name}
      </Button>
      <Dropdown.Popover>
        <Dropdown.Menu
          onAction={(key) => {
            void setSessionModel(session, String(key))
              .catch(() => undefined)
              .then(() => queryClient.invalidateQueries({ queryKey: chatKey(session) }))
          }}
        >
          {models.map((item) => (
            <Dropdown.Item key={item.value} id={item.value} textValue={item.label}>
              {item.label}
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  )
}

interface ChatViewProps {
  readonly session: string
  readonly tabId: string // the files the @ menu lists belong to the tab
  readonly shown?: boolean // false: stay mounted, do not fetch
}

// One session: mode / model / status header, the transcript, open requests and the composer.
export function ChatView({ session, tabId, shown = true }: ChatViewProps): React.JSX.Element {
  const chat = useChat(session, shown)
  const queryClient = useQueryClient()
  const [answering, setAnswering] = useState(false)
  const [answerError, setAnswerError] = useState<{
    readonly id: string
    readonly text: string
  } | null>(null)
  const [rewind, setRewind] = useState<RewindState | null>(null)
  const queued = useEchoes(session)
  const listRef = useRef<HTMLDivElement>(null)
  const atBottom = useRef(true)
  const [awayFromBottom, setAwayFromBottom] = useState(false)
  const messages = chat.data?.messages
  const requests = chat.data?.requests
  const echoed = pendingEchoes(queued, messages ?? [])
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
  const [longChatHidden, setLongChatHidden] = useState(false)
  const [commandError, setCommandError] = useState<string | null>(null)
  const background = chat.data?.background ?? []
  const stopHooks = chat.data?.stopHooks ?? 0
  const updatingTo = chat.data?.updatingTo ?? null
  const model = chat.data?.model ?? null
  const running = chat.data?.running === true
  const mode = chat.data?.mode
  const branch = chat.data?.branch ?? null
  const added = chat.data?.added ?? 0
  const removed = chat.data?.removed ?? 0
  const ahead = chat.data?.ahead ?? null
  const behind = chat.data?.behind ?? null
  const tokens = chat.data?.contextTokens ?? null
  const usage = chat.data?.usage ?? null
  const empty = chat.data !== undefined && messages?.length === 0 && (requests?.length ?? 0) === 0
  // History is shown from the session's transcript even before Claude is started; the first prompt resumes it.
  const resumable = chat.data !== undefined && !running && (messages?.length ?? 0) !== 0

  // The send row shows just an icon; the model, branch, diff, tokens, context fill, plan usage and the bypass flag
  // wait in its popup.
  const contextPercent = usage?.contextPercent ?? null
  const plan = usage?.usage ?? null
  const hasGit = branch !== null || added !== 0 || removed !== 0
  const hasUsage = tokens !== null || contextPercent !== null || plan !== null
  const picker =
    model === null ? null : (
      <ModelPicker
        session={session}
        model={model}
        models={chat.data?.catalog?.models ?? []}
        disabled={working}
      />
    )
  // An icon, not the model name, so the composer keeps its width; the popup holds the picker and the status.
  const modelChip =
    picker === null ? null : (
      <Popover isOpen={infoOpen} onOpenChange={setInfoOpen}>
        <Button isIconOnly size="sm" variant="secondary" aria-label={t('workspace.sessionInfo')}>
          <Cpu width={16} height={16} aria-hidden="true" />
        </Button>
        <Popover.Content placement="top end">
          <Popover.Dialog className="flex w-72 max-w-[92vw] flex-col items-start gap-2">
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              {picker}
              {mode === 'bypassPermissions' ? (
                <Tip content={t('workspace.bypassPermissionsOn')}>
                  <Chip size="sm" color="warning">
                    {t('workspace.bypassShort')}
                  </Chip>
                </Tip>
              ) : null}
            </div>
            {hasGit ? (
              <div className={INFO_GROUP}>
                {branch === null ? (
                  <span className="flex text-xs">
                    <ChangedLines added={added} removed={removed} />
                  </span>
                ) : (
                  <BranchStatus
                    session={session}
                    branch={branch}
                    ahead={ahead}
                    behind={behind}
                    added={added}
                    removed={removed}
                  />
                )}
              </div>
            ) : null}
            {hasUsage ? (
              <div className={INFO_GROUP}>
                <SessionUsage tokens={tokens} contextPercent={contextPercent} plan={plan} />
              </div>
            ) : null}
            <div className={`${INFO_GROUP} flex flex-wrap justify-between gap-2`}>
              <Button
                size="sm"
                variant="secondary"
                isDisabled={working}
                onPress={() => {
                  setInfoOpen(false)
                  setCompacting(true)
                }}
              >
                {t('workspace.compactChat')}
              </Button>
              <Button
                size="sm"
                variant="danger-soft"
                isDisabled={working}
                onPress={() => {
                  // The popup closes first: the question is its own dialog, outside the popup.
                  setInfoOpen(false)
                  setConfirmingClear(true)
                }}
              >
                {t('workspace.clearChat')}
              </Button>
            </div>
          </Popover.Dialog>
        </Popover.Content>
      </Popover>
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

  // Compact and Clear go out as the typed commands would, echoed in the chat like any prompt.
  function sendCommand(command: string): void {
    setInfoOpen(false)
    setCommandError(null)
    addEcho(session, command, messages === undefined ? null : newestUserId(messages))
    sendPrompt(session, command).catch((error: unknown) => {
      dropEchoes(session)
      setCommandError(actionErrorText(error))
    })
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
  function startRewind(uuid: string): void {
    setRewind({ uuid, preview: null, failed: false, busy: true })
    void rewindFiles(session, uuid, true)
      .then((preview) => {
        setRewind({ uuid, preview, failed: false, busy: false })
      })
      .catch(() => {
        setRewind({ uuid, preview: null, failed: true, busy: false })
      })
  }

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
            className="flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden p-2"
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
            <div className="flex min-h-full shrink-0 flex-col gap-2">
              {chat.data?.hasMore === true ? (
                <p className="text-center text-xs text-muted">
                  {t('workspace.earlierMessagesAreNotShown')}
                </p>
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
                messages={messages ?? []}
                live={(working || (requests ?? []).length !== 0) && !startingNext}
                {...(running && !working ? { onRewind: startRewind } : {})}
              />
              {echoed.map((text, index) => (
                <div
                  key={`echo-${String(index)}-${text}`}
                  className="shrink-0 rounded-lg border border-info bg-accent-soft px-3 py-2 text-sm font-semibold whitespace-pre-wrap wrap-anywhere"
                >
                  {text}
                </div>
              ))}
              {resumable ? (
                <p
                  className="rounded-2xl bg-surface-secondary px-3 py-2 text-center text-xs text-muted"
                  role="status"
                >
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
            <Button
              isIconOnly
              size="sm"
              variant="secondary"
              className="absolute bottom-3 right-4 rounded-full shadow-overlay"
              aria-label={t('workspace.goToTheLatestMessage')}
              onPress={() => {
                const list = listRef.current
                if (list !== null) {
                  list.scrollTop = list.scrollHeight
                  atBottom.current = true
                  setAwayFromBottom(false)
                }
              }}
            >
              <ArrowDown />
            </Button>
          ) : null}
        </div>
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
        {/* A card waiting for an answer, the hooks and an update say on their own what the turn waits for. */}
        {working && stopHooks === 0 && updatingTo === null && (requests ?? []).length === 0 ? (
          <WorkStatus messages={messages ?? []} waiting={startingNext} />
        ) : null}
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
        {/* The turn can end while a subagent or shell it started keeps going; name it (the composer spins for it). */}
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
        {commandError === null ? null : (
          <p role="alert" className="px-3 pb-1 text-xs text-danger">
            {commandError}
          </p>
        )}
        {working ||
        rewind !== null ||
        longChatHidden ||
        tokens === null ||
        tokens < LONG_CHAT_TOKENS ? null : (
          <div
            role="status"
            className="mx-2 flex items-center gap-2 rounded-2xl bg-warning-soft px-3 py-1.5 text-xs"
          >
            <span className="min-w-0 flex-1">
              {t('workspace.chatIsLong', { tokens: String(Math.round(tokens / 1000)) })}
            </span>
            <Button
              size="sm"
              variant="secondary"
              onPress={() => {
                setCompacting(true)
              }}
            >
              {t('workspace.compactNow')}
            </Button>
            <CloseButton
              aria-label={t('workspace.hideLongChat')}
              onPress={() => {
                setLongChatHidden(true)
              }}
            />
          </div>
        )}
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
          list={listRef}
          onQuote={(text) => {
            setQuote((last) => ({ text, id: (last?.id ?? 0) + 1 }))
          }}
          onNote={(note) => {
            addNote(session, note)
          }}
        />
        <ChatComposer
          quote={quote}
          session={session}
          tabId={tabId}
          commands={chat.data?.catalog?.commands ?? []}
          working={working}
          inBackground={background.length !== 0}
          history={prompts}
          status={modelChip}
          onSending={(text) => {
            addEcho(session, text, messages === undefined ? null : newestUserId(messages))
          }}
          onSendFailed={() => {
            dropEchoes(session)
          }}
        />
      </div>
    </ChatFileLinks>
  )
}

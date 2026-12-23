import { ArrowDown, Cpu } from '@gravity-ui/icons'
import { Button, Dropdown, Popover } from '@heroui/react'
import { useQueryClient } from '@tanstack/react-query'
import type { AgentModel, AgentRewind, ChatAnswer, ChatMessage, UsageWindow } from '@workday/core'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { chatKey, useChat, useRefreshFilesAfterTurn } from '../api/useWorkspace.js'
import { actionErrorText } from '../api/useWork.js'
import {
  answerRequest,
  rewindFiles,
  sendPrompt,
  setSessionModel,
  stopBackground,
} from '../api/workspaceApi.js'
import { t } from '../i18n.js'
import { ConfirmDialog } from '../ui/ConfirmDialog.js'
import { QUOTE_EVENT } from '../ui/contextMenuActions.js'
import { ChatFileLinks } from './chatFileLinks.js'
import { BranchStatus } from './BranchStatus.js'
import { ChatComposer, type ChatQuoteRequest } from './ChatComposer.js'
import { SelectionQuote } from './SelectionQuote.js'
import { ChatRequestCard } from './ChatRequestCard.js'
import { ChatRows } from './ChatRows.js'
import {
  addEcho,
  consumeEchoes,
  dropEchoes,
  newestUserId,
  pendingEchoes,
  useEchoes,
} from './promptEchoes.js'
import { SkeletonChat } from '../ui/SkeletonLayouts.js'

const BOTTOM_SLACK_PX = 24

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

const TOKENS_PER_K = 1000

// "Tue Nov 17, 5:00 PM" for a reset after today, "5:00 PM" for one today.
function formatReset(iso: string | null): string | null {
  if (iso === null) {
    return null
  }
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) {
    return null
  }
  const sameDay = at.toDateString() === new Date().toDateString()
  return at.toLocaleString('en-US', {
    ...(sameDay ? {} : { weekday: 'short', month: 'short', day: 'numeric' }),
    hour: 'numeric',
    minute: '2-digit',
  })
}

// The usage thresholds: red from 90%, yellow from 70%, else green.
function usageTone(percent: number): string {
  if (percent >= 90) {
    return 'text-danger'
  }
  return percent >= 70 ? 'text-warning' : 'text-success'
}

function UsageStat({ window }: { readonly window: UsageWindow }): React.JSX.Element {
  const reset = formatReset(window.resetsAt)
  return (
    <span>
      {t('workspace.usage')}:{' '}
      <span className={usageTone(window.percent)}>{String(Math.round(window.percent))}%</span>
      {reset === null ? null : (
        <span className="opacity-70">
          {' '}
          ({t('workspace.resets')} {reset})
        </span>
      )}
    </span>
  )
}

// 75500 -> "75.5K"; small counts stay whole.
function formatTokens(count: number): string {
  return count < TOKENS_PER_K ? String(count) : `${(count / TOKENS_PER_K).toFixed(1)}K`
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

interface RewindState {
  readonly uuid: string
  readonly preview: AgentRewind | null
  readonly failed: boolean
  readonly busy: boolean
}

interface RewindCardProps {
  readonly rewind: RewindState
  readonly onConfirm: () => void
  readonly onCancel: () => void
}

// The question before files are put back, or the reason they cannot be.
function RewindCard({ rewind, onConfirm, onCancel }: RewindCardProps): React.JSX.Element {
  const { preview, failed, busy } = rewind
  const blocked = failed || (preview !== null && !preview.canRewind)
  let message = t('workspace.checkingWhatWouldChange')
  if (failed) {
    message = t('workspace.couldNotRewindTheFiles')
  } else if (preview !== null && !preview.canRewind) {
    message = t('workspace.cannotRewindToThisMessage', {
      reason: preview.error ?? t('workspace.unknownReason'),
    })
  } else if (preview !== null) {
    message = t('workspace.putFileSBackToHow', {
      files: String(preview.files),
      insertions: String(preview.insertions),
      deletions: String(preview.deletions),
    })
  }
  return (
    <div
      className="mx-2 flex flex-wrap items-center gap-2 rounded-2xl bg-warning-soft px-3 py-2 text-sm"
      role="alertdialog"
      aria-label={t('workspace.rewindFiles')}
    >
      <span className="min-w-0 flex-1">{message}</span>
      {blocked || preview === null ? null : (
        <Button size="sm" variant="danger" isDisabled={busy} onPress={onConfirm}>
          {t('workspace.rewind')}
        </Button>
      )}
      <Button size="sm" variant="secondary" onPress={onCancel}>
        {blocked ? t('workspace.close') : t('workspace.cancel')}
      </Button>
    </div>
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
  useRefreshFilesAfterTurn(tabId, working)
  const [quote, setQuote] = useState<ChatQuoteRequest | null>(null)
  const [infoOpen, setInfoOpen] = useState(false)
  const [confirmingClear, setConfirmingClear] = useState(false)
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
  const hasStatus =
    branch !== null ||
    added !== 0 ||
    removed !== 0 ||
    tokens !== null ||
    contextPercent !== null ||
    (usage !== null && usage.usage !== null) ||
    mode === 'bypassPermissions'
  const statusInfo = !hasStatus ? null : (
    <span className="flex flex-col gap-0.5 text-left text-xs">
      {branch === null ? null : (
        <BranchStatus session={session} branch={branch} ahead={ahead} behind={behind} />
      )}
      {added === 0 && removed === 0 ? null : (
        <span>
          <span className="text-success">+{added}</span>{' '}
          <span className="text-danger">-{removed}</span>
        </span>
      )}
      {tokens === null ? null : (
        <span>
          {t('workspace.tokens')}: <span className="font-semibold">{formatTokens(tokens)}</span>
        </span>
      )}
      {contextPercent === null ? null : (
        <span>
          {t('workspace.contextUsed')}:{' '}
          <span className={usageTone(contextPercent)}>{String(Math.round(contextPercent))}%</span>
        </span>
      )}
      {usage === null || usage.usage === null ? null : <UsageStat window={usage.usage} />}
      {mode === 'bypassPermissions' ? <span>{t('workspace.bypassPermissionsOn')}</span> : null}
    </span>
  )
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
            {picker}
            {statusInfo}
            <div className="flex w-full flex-wrap gap-2 border-t border-separator pt-2">
              <Button
                size="sm"
                variant="secondary"
                isDisabled={working}
                onPress={() => {
                  sendCommand('/compact')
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

  // The transcript took over the echoes its new user rows stand for; only the shown, loaded chat decides.
  useEffect(() => {
    if (shown && messages !== undefined && queued !== null) {
      consumeEchoes(session, messages)
    }
  }, [shown, messages, queued, session])

  // Compact and Clear go out as the typed commands would, echoed in the chat like any prompt.
  function sendCommand(command: '/compact' | '/clear'): void {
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

  function confirmRewind(): void {
    if (rewind === null) {
      return
    }
    const { uuid } = rewind
    setRewind({ ...rewind, busy: true })
    void rewindFiles(session, uuid, false)
      .then((done) => {
        setRewind(done.canRewind ? null : { uuid, preview: done, failed: false, busy: false })
      })
      .catch(() => {
        setRewind({ uuid, preview: null, failed: true, busy: false })
      })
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
            className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overflow-x-hidden p-2"
            onScroll={(event) => {
              const list = event.currentTarget
              // A hidden list reports 0 for everything: that says nothing about where the reader was.
              if (list.clientHeight === 0) {
                return
              }
              atBottom.current =
                list.scrollHeight - list.scrollTop - list.clientHeight < BOTTOM_SLACK_PX
              setAwayFromBottom(!atBottom.current)
            }}
          >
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
            <ChatRows
              session={session}
              messages={messages ?? []}
              {...(running && !working ? { onRewind: startRewind } : {})}
            />
            {echoed.map((text, index) => (
              <div
                key={`echo-${String(index)}-${text}`}
                className="max-w-[80%] self-end rounded-2xl bg-accent-soft px-3 py-1.5 text-sm whitespace-pre-wrap wrap-anywhere"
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
            onConfirm={confirmRewind}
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

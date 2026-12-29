import { Clock, Picture } from '@gravity-ui/icons'
import { Button, CloseButton, Spinner, TextArea } from '@heroui/react'
import { useQueryClient } from '@tanstack/react-query'
import type { AgentCommand, AgentImage, AgentImageType, PastChat } from '@workmate/core'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ApiError } from '../api/client.js'
import { useSettings } from '../api/useSettings.js'
import { asideQuestion } from './asideStore.js'
import { chatKey, useFilePaths, usePastChats } from '../api/useWorkspace.js'
import { interruptSession, resumeChat, sendPrompt } from '../api/workspaceApi.js'
import { errorText } from '../errors.js'
import { formatShortDate, getLanguage, t } from '../i18n.js'
import { chatDrafts, type PastedImage } from './chatDrafts.js'
import { notesOf, setNotes, useChatNotes, withNotes } from './chatNotes.js'
import { withQuote } from './chatQuote.js'
import { NoteList } from './NoteList.js'
import { useNarrow, useTouch } from '../shell/useNarrow.js'
import { Tip } from '../ui/Tip.js'
import {
  activeToken,
  applySuggestion,
  commandSuggestions,
  fileSuggestions,
  pastChatSuggestions,
  withResume,
  type Suggestion,
} from './composerMenu.js'

const MAX_ROWS_PX = 160 // 8 lines of text-sm
const MAX_IMAGES = 5
const MAX_IMAGE_BYTES = 5_000_000
const IMAGE_TYPES: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
])

function isImageType(value: string): value is AgentImageType {
  return IMAGE_TYPES.has(value)
}

// The base64 part of a data URL read from the pasted file.
function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const url = typeof reader.result === 'string' ? reader.result : ''
      resolve(url.slice(url.indexOf(',') + 1))
    }
    reader.onerror = () => {
      reject(new Error('read failed'))
    }
    reader.readAsDataURL(file)
  })
}

interface ChatComposerProps {
  readonly session: string
  readonly tabId: string
  readonly commands: readonly AgentCommand[]
  readonly working: boolean
  readonly inBackground?: boolean // the turn ended but a subagent or shell it started still runs: spinner, no Stop
  readonly onSending?: (text: string) => void // the prompt is on its way: the chat shows it at once
  readonly onSendFailed?: () => void
  readonly history?: readonly string[] // the user's earlier prompts, oldest first; Up recalls them
  readonly quote?: ChatQuoteRequest | null // text picked with Quote in the chat: added to the draft
  readonly onAside: (question: string) => void // /btw: a question beside the chat; empty just opens it
  readonly status?: React.ReactNode // the model chip (its tooltip holds branch, diff and tokens), in the send row
}

export interface ChatQuoteRequest {
  readonly text: string
  readonly id: number // a new one per Quote press, so the same text quoted twice is added twice
  readonly asked?: boolean // a prompt taken back to be edited, not a quote: it comes first, as it was
  readonly images?: readonly AgentImage[] // attached to the prompt taken back
  readonly command?: boolean // a "/name " picked from the session settings: what was typed becomes its argument
}

function withAdded(draft: string, added: ChatQuoteRequest): string {
  if (added.command === true) {
    return `${added.text}${draft.replace(/^\/\S*\s*/, '')}` // another command's name gives way
  }
  if (added.asked !== true) {
    return withQuote(draft, added.text)
  }
  return draft.trim() === '' ? added.text : `${added.text}\n\n${draft}`
}

function failureText(error: unknown): string {
  if (error instanceof ApiError && error.code !== null) {
    return errorText({ code: error.code })
  }
  return t('workspace.couldNotSend')
}

// The prompt box: Enter sends, Shift+Enter adds a line, while Claude works Stop appears: a message sent now is read at
// Claude's next step, one sent for later when the turn is over.
export function ChatComposer({
  session,
  tabId,
  commands,
  working,
  inBackground = false,
  history = [],
  onSending,
  onSendFailed,
  onAside,
  quote = null,
  status,
}: ChatComposerProps): React.JSX.Element {
  const queryClient = useQueryClient()
  const narrow = useNarrow()
  const touch = useTouch()
  // On a phone the status line above the box already says a turn is running.
  const spinnerInBox = working ? !narrow : inBackground
  const [kept] = useState(() => chatDrafts.read(session))
  const [text, setText] = useState(kept?.text ?? '')
  const [failure, setFailure] = useState<string | null>(null)
  const boxRef = useRef<HTMLTextAreaElement>(null)
  const [caret, setCaret] = useState(0)
  const [images, setImages] = useState<readonly PastedImage[]>(kept?.images ?? [])
  const nextImageId = useRef(Math.max(0, ...images.map((image) => image.id)) + 1)
  const [picked, setPicked] = useState(0)
  const [closedAt, setClosedAt] = useState<string | null>(null) // the text whose menu Esc closed
  const [recall, setRecall] = useState<{ readonly at: number; readonly draft: string } | null>(null)

  const token = activeToken(text, caret)
  const filePaths = useFilePaths(tabId, token?.kind === 'file')
  const pastChats = usePastChats(session, token?.kind === 'resume' && closedAt !== text)
  const timeZone = useSettings().data?.config.timeZone ?? 'UTC'
  const chatNote = (chat: PastChat): string => {
    const at = formatShortDate(new Date(chat.modifiedAt), getLanguage(), timeZone)
    return chat.current ? `${at} - ${t('workspace.shownNow')}` : at
  }
  let suggestions: readonly Suggestion[] = []
  if (token !== null && closedAt !== text) {
    if (token.kind === 'command') {
      suggestions = commandSuggestions(
        withResume(commands, t('workspace.resumeAnEarlierChat')),
        token.query,
      )
    } else if (token.kind === 'resume') {
      suggestions = pastChatSuggestions(
        pastChats.data ?? [],
        token.query,
        (chat) => chat.title ?? t('workspace.untitledChat'),
        chatNote,
      )
    } else {
      suggestions = fileSuggestions(filePaths, token.query)
    }
  }
  const noPastChats = token?.kind === 'resume' && closedAt !== text && pastChats.data?.length === 0
  const current = Math.min(picked, Math.max(suggestions.length - 1, 0))
  const fileInput = useRef<HTMLInputElement>(null)
  const menuRef = useRef<HTMLUListElement>(null)
  useEffect(() => {
    const option = menuRef.current?.querySelector('[aria-selected="true"]')
    if (typeof option?.scrollIntoView === 'function') {
      option.scrollIntoView({ block: 'nearest' })
    }
  }, [current])
  const notes = useChatNotes(session)
  const canSend = text.trim() !== '' || images.length !== 0 || notes.length !== 0

  function choose(suggestion: Suggestion): void {
    if (token === null) {
      return
    }
    if (token.kind === 'resume') {
      setText('')
      setPicked(0)
      void run(() => resumeChat(session, suggestion.key))
      return
    }
    const next = applySuggestion(text, caret, token, suggestion)
    setText(next.text)
    setCaret(next.caret)
    setPicked(0)
    requestAnimationFrame(() => {
      boxRef.current?.focus()
      boxRef.current?.setSelectionRange(next.caret, next.caret)
    })
  }

  // A quote lands at the end of the draft with the caret under it, ready for the reply.
  useEffect(() => {
    if (quote === null) {
      return
    }
    setText((draft) => {
      const next = withAdded(draft, quote)
      requestAnimationFrame(() => {
        boxRef.current?.focus()
        boxRef.current?.setSelectionRange(next.length, next.length)
      })
      return next
    })
    const added = quote.images ?? []
    if (added.length !== 0) {
      const first = nextImageId.current
      nextImageId.current += added.length
      setImages((current) => [
        ...added.map((image, index) => ({ ...image, id: first + index })),
        ...current,
      ])
    }
  }, [quote])

  // Kept while it is written. A recalled prompt only shows; what was typed before it is the draft.
  const unsent = recall?.draft ?? text
  useEffect(() => {
    if (unsent === '' && images.length === 0) {
      chatDrafts.forget(session)
    } else {
      chatDrafts.keep(session, { text: unsent, images })
    }
  }, [session, unsent, images])

  // Grow with the text up to eight lines, then scroll.
  useLayoutEffect(() => {
    const box = boxRef.current
    if (box !== null) {
      box.style.height = 'auto'
      box.style.height = `${String(Math.min(box.scrollHeight, MAX_ROWS_PX))}px`
    }
  }, [text])

  async function run(action: () => Promise<void>, onFail?: () => void): Promise<void> {
    try {
      await action()
      setFailure(null)
    } catch (error: unknown) {
      setFailure(failureText(error))
      onFail?.()
    }
    await queryClient.invalidateQueries({ queryKey: chatKey(session) })
  }

  // A prompt that did not go out is back in the box, before anything typed since. It goes through the kept draft:
  // the view may have been left while it was sent.
  function putBack(typed: string, attached: readonly PastedImage[]): void {
    const since = chatDrafts.read(session)
    const parts = [typed, since?.text ?? ''].filter((part) => part.trim() !== '')
    const draft = {
      text: parts.join('\n\n'),
      images: [...attached, ...(since?.images ?? [])],
    }
    chatDrafts.keep(session, draft)
    setRecall(null)
    setText(draft.text)
    setImages(draft.images)
  }

  function submit(later = false): void {
    const prompt = withNotes(notes, text)
    if (!canSend) {
      return
    }
    setRecall(null)
    const aside = images.length === 0 && notes.length === 0 ? asideQuestion(text) : null
    if (aside !== null) {
      setText('')
      onAside(aside)
      return
    }
    const attached = images.map(({ mediaType, data }) => ({ mediaType, data }))
    setText('')
    setImages([])
    setNotes(session, [])
    if (prompt !== '' && !later) {
      onSending?.(prompt)
    }
    void run(
      () => sendPrompt(session, prompt, attached, later),
      () => {
        putBack(text, images)
        // Notes gathered over a long answer are not typed again: back above the input, before any made since.
        const all = [...notes, ...notesOf(session)]
        setNotes(
          session,
          all.map((note, index) => ({ ...note, id: index + 1 })),
        )
        if (!later) {
          onSendFailed?.()
        }
      },
    )
  }

  async function attach(files: readonly File[]): Promise<void> {
    setFailure(null)
    const room = MAX_IMAGES - images.length
    if (files.length > room || files.some((file) => file.size > MAX_IMAGE_BYTES)) {
      setFailure(t('workspace.atMost5ImagesOf5'))
    }
    const accepted = files
      .filter((file) => file.size <= MAX_IMAGE_BYTES)
      .slice(0, Math.max(room, 0))
    try {
      const added = await Promise.all(
        accepted.map(async (file): Promise<PastedImage> => {
          const mediaType = isImageType(file.type) ? file.type : 'image/png'
          const id = nextImageId.current
          nextImageId.current += 1
          return { id, mediaType, data: await readBase64(file) }
        }),
      )
      setImages((current) => [...current, ...added])
    } catch {
      setFailure(t('workspace.couldNotReadTheImage'))
    }
  }

  function onPaste(event: React.ClipboardEvent<HTMLTextAreaElement>): void {
    const files = [...event.clipboardData.files].filter((file) => isImageType(file.type))
    if (files.length !== 0) {
      event.preventDefault()
      void attach(files)
    }
  }

  // A dropped file never falls through to the browser, which would open it in place of the app.
  function onDrop(event: React.DragEvent<HTMLDivElement>): void {
    const dropped = [...event.dataTransfer.files]
    if (dropped.length === 0) {
      return
    }
    event.preventDefault()
    const pictures = dropped.filter((file) => isImageType(file.type))
    if (pictures.length === 0) {
      setFailure(t('workspace.onlyImages'))
    } else {
      void attach(pictures)
    }
  }

  function stop(): void {
    void run(() => interruptSession(session))
  }

  function showRecalled(value: string): void {
    setText(value)
    setCaret(value.length)
    requestAnimationFrame(() => {
      boxRef.current?.setSelectionRange(value.length, value.length)
    })
  }

  // Up at the first line steps back through the earlier prompts, Down at the last line forward again to the draft.
  function recallHistory(event: React.KeyboardEvent<HTMLTextAreaElement>): boolean {
    const caret = event.currentTarget.selectionStart
    const up = event.key === 'ArrowUp'
    const onEdgeLine = !(up ? text.slice(0, caret) : text.slice(caret)).includes('\n')
    if (event.shiftKey || !onEdgeLine || history.length === 0 || (!up && recall === null)) {
      return false
    }
    const at = up
      ? Math.max((recall?.at ?? history.length) - 1, 0)
      : (recall?.at ?? history.length) + 1
    event.preventDefault()
    if (at >= history.length) {
      showRecalled(recall?.draft ?? '')
      setRecall(null)
      return true
    }
    setRecall({ at, draft: recall?.draft ?? text })
    showRecalled(history[at] ?? '')
    return true
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>): void {
    const chosen = suggestions[current]
    if (chosen !== undefined) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        const step = event.key === 'ArrowDown' ? 1 : -1
        setPicked((current + step + suggestions.length) % suggestions.length)
        return
      }
      if ((event.key === 'Enter' && !event.shiftKey) || event.key === 'Tab') {
        event.preventDefault()
        choose(chosen)
        return
      }
      if (event.key === 'Escape') {
        setClosedAt(text)
        return
      }
    }
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      if (recallHistory(event)) {
        return
      }
    }
    if (event.key === 'Enter' && !event.shiftKey && !touch && !event.nativeEvent.isComposing) {
      event.preventDefault()
      submit()
    } else if (event.key === 'Escape' && working) {
      stop()
    }
  }

  return (
    <div
      className="relative flex flex-col gap-1 p-2"
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes('Files')) {
          event.preventDefault()
        }
      }}
      onDrop={onDrop}
    >
      {suggestions.length === 0 ? null : (
        <ul
          ref={menuRef}
          role="listbox"
          aria-label={t('workspace.suggestions')}
          className="absolute inset-x-2 bottom-full z-10 mb-1 flex max-h-64 flex-col gap-0.5 overflow-auto rounded-2xl bg-surface p-1 shadow-surface"
        >
          {suggestions.map((suggestion, index) => (
            <li key={suggestion.key} role="presentation">
              <button
                type="button"
                role="option"
                aria-selected={index === current}
                className="list-row flex w-full items-baseline gap-2 px-3 py-1.5 text-sm"
                onMouseDown={(event) => {
                  event.preventDefault()
                  choose(suggestion)
                }}
              >
                <span className="max-w-[70%] shrink-0 truncate font-mono">{suggestion.label}</span>
                <span className="truncate text-xs text-muted">{suggestion.note}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {noPastChats ? (
        <p
          className="absolute inset-x-2 bottom-full z-10 mb-1 rounded-2xl bg-surface px-4 py-2 text-sm text-muted shadow-surface"
          role="status"
        >
          {t('workspace.noEarlierChats')}
        </p>
      ) : null}
      {failure === null ? null : (
        <p className="text-sm text-danger" role="alert">
          {failure}
        </p>
      )}
      <NoteList session={session} notes={notes} />
      {images.length === 0 ? null : (
        <ul className="flex flex-wrap gap-2" aria-label={t('workspace.attachedImages')}>
          {images.map((image) => (
            <li key={image.id} className="relative">
              <img
                alt={t('workspace.pastedImage')}
                className="size-16 rounded-lg object-cover"
                src={`data:${image.mediaType};base64,${image.data}`}
              />
              <CloseButton
                className="absolute -right-1 -top-1 size-5 bg-surface shadow-surface hover:bg-danger hover:text-danger-foreground"
                aria-label={t('workspace.removeImage')}
                onPress={() => {
                  setImages((current) => current.filter((item) => item.id !== image.id))
                }}
              />
            </li>
          ))}
        </ul>
      )}
      {/* The buttons keep one line's height at the bottom however tall the text grows. */}
      <div className="flex items-end gap-2">
        <div className="relative min-w-0 flex-1">
          <TextArea
            ref={boxRef}
            fullWidth
            variant="secondary"
            rows={1}
            className={`block resize-none overflow-y-auto placeholder:truncate ${narrow && !spinnerInBox ? 'pr-9' : 'pr-14'}`}
            aria-label={t('workspace.messageToClaude')}
            placeholder={
              narrow ? t('workspace.messageClaude') : t('workspace.enterToSendShiftEnterFor')
            }
            value={text}
            onChange={(event) => {
              setText(event.target.value)
              setRecall(null)
              setCaret(event.target.selectionStart)
              setPicked(0)
            }}
            onSelect={(event) => {
              setCaret(event.currentTarget.selectionStart)
            }}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
          />
          <div className="absolute right-2 top-0 flex h-10 items-center gap-1">
            {text === '' ? null : (
              <Tip className="flex" content={t('workspace.clearText')}>
                <CloseButton
                  className="size-6"
                  aria-label={t('workspace.clearText')}
                  onPress={() => {
                    setText('')
                    setRecall(null)
                    boxRef.current?.focus()
                  }}
                />
              </Tip>
            )}
            {spinnerInBox ? (
              <span className="flex items-center" role="status">
                <Spinner
                  size="sm"
                  aria-label={
                    working ? t('workspace.working') : t('workspace.runningInTheBackground')
                  }
                />
              </span>
            ) : null}
          </div>
        </div>
        <input
          ref={fileInput}
          type="file"
          hidden
          multiple
          accept={[...IMAGE_TYPES].join(',')}
          aria-label={t('workspace.chooseImages')}
          onChange={(event) => {
            const chosen = [...(event.target.files ?? [])]
            event.target.value = ''
            if (chosen.length !== 0) {
              void attach(chosen)
            }
          }}
        />
        <Tip className="flex h-10 shrink-0 items-center" content={t('workspace.attachImages')}>
          <Button
            isIconOnly
            size="sm"
            variant="secondary"
            aria-label={t('workspace.attachImages')}
            onPress={() => {
              fileInput.current?.click()
            }}
          >
            <Picture width={16} height={16} aria-hidden="true" />
          </Button>
        </Tip>
        {status === undefined ? null : (
          <div className="flex h-10 shrink-0 items-center">{status}</div>
        )}
        {working ? (
          <Button
            variant="danger"
            size="md"
            className="h-10 shrink-0"
            isIconOnly={narrow}
            aria-label={t('workspace.stop')}
            onPress={stop}
          >
            {narrow ? (
              <span className="size-3 rounded-xs bg-current" aria-hidden="true" />
            ) : (
              t('workspace.stop')
            )}
          </Button>
        ) : null}
        {/* No room for it on a phone; there the waiting message's own row has the same button. */}
        {working && canSend && !narrow ? (
          <Tip className="flex shrink-0" content={t('workspace.sendAfterTurn')}>
            <Button
              isIconOnly
              variant="secondary"
              size="md"
              className="h-10"
              aria-label={t('workspace.sendAfterTurn')}
              onPress={() => {
                submit(true)
              }}
            >
              <Clock width={16} height={16} aria-hidden="true" />
            </Button>
          </Tip>
        ) : null}
        <Button
          // A disabled primary still reads as clickable; the neutral look says there is nothing to send.
          variant={canSend ? 'primary' : 'secondary'}
          size="md"
          className="h-10 shrink-0"
          isDisabled={!canSend}
          onPress={() => {
            submit()
          }}
        >
          {t('workspace.send')}
        </Button>
      </div>
    </div>
  )
}

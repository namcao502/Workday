import { Button, CloseButton, Spinner, TextArea } from '@heroui/react'
import { useEffect, useRef, useState } from 'react'
import { t } from '../i18n.js'
import { useTouch } from '../shell/useNarrow.js'
import { Tip } from '../ui/Tip.js'
import { askBeside, clearAside, setAsideOpen, useAside } from './asideStore.js'
import { ChatMarkdown } from './ChatRows.js'

const QUESTION =
  'self-end max-w-[85%] rounded-2xl bg-accent-soft px-3 py-1.5 text-sm whitespace-pre-wrap wrap-anywhere'

interface AsidePanelProps {
  readonly session: string
  readonly onUse: (answer: string) => void // quotes an answer in the message box
  readonly onClosed: () => void
}

// Questions beside the chat: Claude answers from what the chat holds, and the chat goes on without them.
export function AsidePanel({
  session,
  onUse,
  onClosed,
}: AsidePanelProps): React.JSX.Element | null {
  const { open, turns, asking, problem } = useAside(session)
  const touch = useTouch()
  const [text, setText] = useState('')
  const boxRef = useRef<HTMLTextAreaElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (open) {
      boxRef.current?.focus()
    }
  }, [open])
  useEffect(() => {
    const list = listRef.current
    if (list !== null) {
      list.scrollTop = list.scrollHeight
    }
  }, [open, turns.length, asking, problem])

  if (!open) {
    return null
  }

  function close(): void {
    setAsideOpen(session, false)
    onClosed()
  }

  function submit(): void {
    const question = text.trim()
    if (question === '' || asking !== null) {
      return
    }
    setText('')
    void askBeside(session, question).then((answered) => {
      if (!answered) {
        setText((since) => (since === '' ? question : since))
      }
    })
  }

  return (
    <section
      aria-label={t('workspace.aside')}
      className="mx-2 flex max-h-[60%] shrink-0 flex-col gap-2 rounded-2xl border border-accent bg-surface p-2"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          close()
        }
      }}
    >
      <div className="flex items-center gap-2 px-1">
        <span className="text-sm font-semibold">{t('workspace.aside')}</span>
        <span className="min-w-0 flex-1 truncate text-xs text-muted">
          {t('workspace.asideHint')}
        </span>
        {turns.length === 0 ? null : (
          <Button
            size="sm"
            variant="ghost"
            className="h-6 px-2 text-xs pointer-coarse:h-10"
            onPress={() => {
              clearAside(session)
            }}
          >
            {t('workspace.asideClear')}
          </Button>
        )}
        <CloseButton aria-label={t('workspace.asideClose')} onPress={close} />
      </div>
      {turns.length === 0 && asking === null && problem === null ? null : (
        <div ref={listRef} className="flex min-h-0 flex-col gap-2 overflow-y-auto px-1">
          {turns.map((turn, index) => (
            <div key={index} className="flex flex-col gap-1">
              <div className={QUESTION}>{turn.question}</div>
              <ChatMarkdown text={turn.response} />
              <Tip className="flex self-start" content={t('workspace.asideUseHint')}>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-6 px-2 text-xs text-muted pointer-coarse:h-10"
                  onPress={() => {
                    onUse(turn.response)
                  }}
                >
                  {t('workspace.asideUse')}
                </Button>
              </Tip>
            </div>
          ))}
          {asking === null ? null : (
            <>
              <div className={QUESTION}>{asking}</div>
              <span role="status">
                <Spinner size="sm" aria-label={t('workspace.working')} />
              </span>
            </>
          )}
          {problem === null ? null : (
            <p role="alert" className="m-0 text-sm text-danger">
              {problem}
            </p>
          )}
        </div>
      )}
      <div className="flex items-end gap-2">
        <TextArea
          ref={boxRef}
          variant="secondary"
          rows={1}
          className="min-w-0 flex-1 resize-none"
          aria-label={t('workspace.asideQuestion')}
          placeholder={t('workspace.asideQuestion')}
          value={text}
          onChange={(event) => {
            setText(event.target.value)
          }}
          onKeyDown={(event) => {
            if (
              event.key === 'Enter' &&
              !event.shiftKey &&
              !touch &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault()
              submit()
            }
          }}
        />
        <Button
          variant="secondary"
          className="h-10 shrink-0"
          isDisabled={text.trim() === '' || asking !== null}
          onPress={submit}
        >
          {t('workspace.asideAsk')}
        </Button>
      </div>
    </section>
  )
}

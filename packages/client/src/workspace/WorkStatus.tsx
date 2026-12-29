import type { ChatMessage } from '@workmate/core'
import { useEffect, useState } from 'react'
import { t } from '../i18n.js'
import { TodoList } from './ChatRows.js'
import { chatItems, latestTodos } from './taskModel.js'

const TICK_MS = 1000

// "0:42", "12:05", "1:02:09"
function clock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  const pad = (value: number): string => String(value).padStart(2, '0')
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds / 60) % 60
  return hours === 0
    ? `${String(minutes)}:${pad(seconds % 60)}`
    : `${String(hours)}:${pad(minutes)}:${pad(seconds % 60)}`
}

function useNow(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now())
    }, TICK_MS)
    return () => {
      clearInterval(timer)
    }
  }, [])
  return now
}

interface WorkStatusProps {
  readonly messages: readonly ChatMessage[]
  readonly waiting: boolean // the sent prompt is not in the transcript yet: the rows are the request before it
}

// Above the input while Claude works: the step it is on, for how long, and its checklist.
export function WorkStatus({ messages, waiting }: WorkStatusProps): React.JSX.Element {
  const now = useNow()
  const [listOpen, setListOpen] = useState(false)
  const last = waiting ? undefined : chatItems(messages).at(-1)
  const replies = last === undefined ? [] : last.kind === 'task' ? last.replies : last.messages
  const start = Date.parse((last?.kind === 'task' ? last.prompt[0]?.at : null) ?? '')
  const step = replies.findLast(
    (message) => message.role === 'tool' && message.status === 'running',
  )
  const todos = latestTodos(replies)
  const done = todos.filter((todo) => todo.status === 'completed').length
  return (
    <div className="mx-2 mb-1 flex flex-col gap-1.5 rounded-lg border border-separator bg-surface px-3 py-1.5 text-xs">
      <div className="flex min-w-0 items-center gap-2">
        <span className="size-2 shrink-0 animate-pulse rounded-full bg-info" aria-hidden="true" />
        <span className="min-w-0 truncate" role="status">
          {step === undefined ? (
            <span className="text-muted">{t('workspace.claudeIsThinking')}</span>
          ) : (
            <>
              <span className="font-semibold">{step.toolName}</span>{' '}
              <span className="font-mono text-muted">{step.toolDetail}</span>
            </>
          )}
        </span>
        {Number.isNaN(start) ? null : (
          <span className="ml-auto shrink-0 text-muted tabular-nums">{clock(now - start)}</span>
        )}
        {todos.length === 0 ? null : (
          <button
            type="button"
            aria-expanded={listOpen}
            className="shrink-0 text-accent hover:underline pointer-coarse:min-h-10"
            onClick={() => {
              setListOpen(!listOpen)
            }}
          >
            {t('workspace.checklist', { done: String(done), total: String(todos.length) })}
          </button>
        )}
      </div>
      {listOpen && todos.length !== 0 ? (
        <div className="max-h-48 overflow-auto">
          <TodoList todos={todos} />
        </div>
      ) : null}
    </div>
  )
}

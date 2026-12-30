import { ChevronRight } from '@gravity-ui/icons'
import type { ChatMessage } from '@workmate/core'
import { useEffect, useMemo, useState } from 'react'
import { t } from '../i18n.js'
import { groupRows, RowList, TodoList } from './ChatRows.js'
import { chatItems, latestTodos, stepCount, taskParts } from './taskModel.js'

const TICK_MS = 1000
const NONE: readonly ChatMessage[] = []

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

// Under the newest request while Claude works: the step it is on, how many it took, for how long, and its checklist.
// A click opens the steps.
export function WorkStatus({ messages, waiting }: WorkStatusProps): React.JSX.Element {
  const now = useNow()
  const [listOpen, setListOpen] = useState(false)
  const [stepsOpen, setStepsOpen] = useState(false)
  const last = useMemo(
    () => (waiting ? undefined : chatItems(messages).at(-1)),
    [messages, waiting],
  )
  const replies = last === undefined ? NONE : last.kind === 'task' ? last.replies : last.messages
  const start = Date.parse((last?.kind === 'task' ? last.prompt[0]?.at : null) ?? '')
  const step = replies.findLast(
    (message) => message.role === 'tool' && message.status === 'running',
  )
  const todos = latestTodos(replies)
  const done = todos.filter((todo) => todo.status === 'completed').length
  const steps = last?.kind === 'task' ? stepCount(replies) : 0
  // Kept between the clock's ticks: a long turn has hundreds of rows.
  const stepRows = useMemo(
    () =>
      stepsOpen ? (
        <RowList rows={taskParts(replies).work.flatMap((message) => groupRows([message], false))} />
      ) : null,
    [replies, stepsOpen],
  )
  return (
    <div className="flex shrink-0 flex-col gap-1.5 py-1 text-xs text-muted">
      <div className="flex min-w-0 items-center gap-2">
        <span className="size-2 shrink-0 animate-pulse rounded-full bg-info" aria-hidden="true" />
        <span className="min-w-0 truncate" role="status">
          {step === undefined ? (
            t('workspace.claudeIsThinking')
          ) : (
            <>
              <span className="font-semibold text-foreground">{step.toolName}</span>{' '}
              <span className="font-mono">{step.toolDetail}</span>
            </>
          )}
        </span>
        {steps === 0 ? null : (
          <button
            type="button"
            aria-expanded={stepsOpen}
            className="flex shrink-0 cursor-pointer items-center gap-1 hover:text-foreground pointer-coarse:min-h-10"
            onClick={() => {
              setStepsOpen(!stepsOpen)
            }}
          >
            {t('workspace.steps', { length: String(steps) })}
            <ChevronRight
              width={14}
              height={14}
              aria-hidden="true"
              className={`transition-transform motion-reduce:transition-none ${stepsOpen ? 'rotate-90' : ''}`}
            />
          </button>
        )}
        {Number.isNaN(start) ? null : (
          <span className="shrink-0 tabular-nums">{clock(now - start)}</span>
        )}
        {todos.length === 0 ? null : (
          <button
            type="button"
            aria-expanded={listOpen}
            className="shrink-0 cursor-pointer text-accent hover:underline pointer-coarse:min-h-10"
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
      {stepRows === null ? null : (
        <div className="flex max-h-[32rem] flex-col gap-1 overflow-auto pl-4">{stepRows}</div>
      )}
    </div>
  )
}

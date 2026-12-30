import type { ChatMessage } from '@workmate/core'
import { memo, useMemo } from 'react'
import { ChatSessionContext, groupRows, RowList } from './ChatRows.js'
import { chatItems } from './taskModel.js'
import { TaskBlock } from './TaskBlock.js'

// The newest requests start open: the one before last too, so a new request does not fold what is being read.
const OPEN_TASKS = 2

interface ChatTasksProps {
  readonly session: string
  readonly messages: readonly ChatMessage[]
  readonly live?: boolean // Claude works on the newest request
  readonly statusBelow?: boolean // the chat's own line under the newest one tells its steps
  readonly onRewind?: (uuid: string) => void
}

// The chat as a work log: a block per request, and the rows that belong to none between them. Memoized: a tab
// switch or a card opening under the chat leaves its messages as they were.
export const ChatTasks = memo(function ChatTasks({
  session,
  messages,
  live = false,
  statusBelow = false,
  onRewind,
}: ChatTasksProps): React.JSX.Element {
  const items = useMemo(() => chatItems(messages), [messages])
  const openIds = new Set(
    items
      .filter((item) => item.kind === 'task')
      .slice(-OPEN_TASKS)
      .map((item) => item.id),
  )
  return (
    <ChatSessionContext.Provider value={session}>
      {items.map((item, index) =>
        item.kind === 'rows' ? (
          <RowList key={item.id} rows={groupRows(item.messages)} onRewind={onRewind} />
        ) : (
          <TaskBlock
            key={item.id}
            task={item}
            live={live && index === items.length - 1}
            statusBelow={statusBelow}
            startsOpen={openIds.has(item.id)}
            onRewind={onRewind}
          />
        ),
      )}
    </ChatSessionContext.Provider>
  )
})

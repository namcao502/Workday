import type { ChatMessage, ChatPage } from '@workmate/core'
import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { actionErrorText } from '../api/useWork.js'
import { getEarlierChat } from '../api/workspaceApi.js'

const NO_MESSAGES: readonly ChatMessage[] = []

export interface History {
  readonly latest: ChatPage // the chat view this history joins on to
  readonly messages: readonly ChatMessage[] // all older than the first of `latest`
  readonly hasMore: boolean
}

// The chat view keeps only its newest rows, so what it lets go moves into the history. Null when the two no longer
// join: another conversation, one the view holds in full, or a view that moved on past rows never seen here.
export function followLatest(history: History, latest: ChatPage): History | null {
  const first = latest.messages[0]
  const lastSeen = history.latest.messages.at(-1)
  if (
    latest.transcript !== history.latest.transcript ||
    !latest.hasMore ||
    first === undefined ||
    lastSeen === undefined ||
    first.id > lastSeen.id
  ) {
    return null
  }
  const known = [...history.messages, ...history.latest.messages]
  const messages = known.filter((message) => message.id < first.id)
  const isSame = messages.length === history.messages.length
  return { ...history, latest, messages: isSame ? history.messages : messages }
}

export interface EarlierMessages {
  readonly messages: readonly ChatMessage[] // the loaded history and the chat view's own rows
  readonly hasMore: boolean
  readonly loading: boolean
  readonly error: string | null
  readonly load: () => Promise<void>
}

// Pages back through the transcript on request; the reader stays at the row they were on.
export function useEarlierMessages(
  session: string,
  latest: ChatPage | undefined,
  listRef: RefObject<HTMLElement | null>,
): EarlierMessages {
  const [history, setHistory] = useState<History | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fromBottom = useRef<number | null>(null)
  const latestRef = useRef(latest)
  useLayoutEffect(() => {
    latestRef.current = latest
  }, [latest])

  let current = history
  if (history !== null && latest !== undefined && history.latest !== latest) {
    current = followLatest(history, latest)
    setHistory(current)
  }
  const older = current?.messages ?? NO_MESSAGES
  const newest = latest?.messages ?? NO_MESSAGES
  const messages = useMemo(
    () => (older.length === 0 ? newest : [...older, ...newest]),
    [older, newest],
  )

  // Only after a load: the rows that went in above must not push away what is being read.
  useLayoutEffect(() => {
    const list = listRef.current
    if (list !== null && fromBottom.current !== null) {
      list.scrollTop = list.scrollHeight - fromBottom.current
      fromBottom.current = null
    }
  }, [older, listRef])

  async function load(): Promise<void> {
    const first = messages[0]
    if (first === undefined || loading) {
      return
    }
    setLoading(true)
    setError(null)
    try {
      const page = await getEarlierChat(session, first.id)
      const view = latestRef.current
      if (view !== undefined && view.transcript === page.transcript) {
        const list = listRef.current
        fromBottom.current = list === null ? null : list.scrollHeight - list.scrollTop
        setHistory((last) => {
          const base = last ?? { latest: view, messages: NO_MESSAGES }
          return {
            latest: base.latest,
            messages: [...page.messages, ...base.messages],
            hasMore: page.hasMore,
          }
        })
      }
    } catch (failure: unknown) {
      setError(actionErrorText(failure))
    }
    setLoading(false)
  }

  return {
    messages,
    hasMore: messages.length !== 0 && (current?.hasMore ?? latest?.hasMore === true),
    loading,
    error,
    load,
  }
}

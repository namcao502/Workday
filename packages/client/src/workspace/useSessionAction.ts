import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { chatKey } from '../api/useWorkspace.js'
import { actionErrorText } from '../api/useWork.js'

export interface SessionAction {
  readonly problem: string | null // why the last one failed
  readonly run: (action: () => Promise<void>) => Promise<boolean> // true once it went through
}

// Changes something of a session, then reads its chat again.
export function useSessionAction(session: string): SessionAction {
  const queryClient = useQueryClient()
  const [problem, setProblem] = useState<string | null>(null)
  async function run(action: () => Promise<void>): Promise<boolean> {
    setProblem(null)
    let done = false
    try {
      await action()
      done = true
    } catch (error: unknown) {
      setProblem(actionErrorText(error))
    }
    await queryClient.invalidateQueries({ queryKey: chatKey(session) })
    return done
  }
  return { problem, run }
}

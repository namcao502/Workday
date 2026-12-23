import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { chooseAutopilot, type AutopilotChoice } from '../api/autopilotApi.js'
import { queryKeys } from '../api/client.js'
import { t } from '../i18n.js'

export interface AutopilotChooser {
  readonly choose: (id: number, choice: AutopilotChoice) => void
  readonly message: string | null // the request was gone: approved elsewhere, or expired
}

// Approve or skip one of the agent's requests, from its own dialog or the waiting list.
export function useAutopilotChoice(): AutopilotChooser {
  const queryClient = useQueryClient()
  const [message, setMessage] = useState<string | null>(null)

  async function run(id: number, choice: AutopilotChoice): Promise<void> {
    setMessage(null)
    try {
      queryClient.setQueryData(queryKeys.autopilot, await chooseAutopilot(id, choice))
    } catch {
      setMessage(t('autopilot.gone'))
      await queryClient.invalidateQueries({ queryKey: queryKeys.autopilot })
    }
  }

  return {
    choose: (id, choice) => {
      void run(id, choice)
    },
    message,
  }
}

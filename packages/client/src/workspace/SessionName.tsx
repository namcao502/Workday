import { Button, Input } from '@heroui/react'
import { useQueryClient } from '@tanstack/react-query'
import { MAX_SESSION_NAME_LENGTH } from '@workmate/core'
import { useState } from 'react'
import { queryKeys } from '../api/client.js'
import { useWorkspace } from '../api/useWorkspace.js'
import { setSessionName } from '../api/workspaceApi.js'
import { t } from '../i18n.js'
import type { SessionAction } from './useSessionAction.js'

interface SessionNameProps {
  readonly session: string
  readonly run: SessionAction['run']
}

// The name on the session's button: the user's own, else what the chat is about (the placeholder).
export function SessionName({ session, run }: SessionNameProps): React.JSX.Element {
  const queryClient = useQueryClient()
  const view = useWorkspace().data?.sessions.find((candidate) => candidate.name === session)
  const title = view?.title ?? null
  const given = view?.named === true ? (title ?? '') : ''
  const [typed, setTyped] = useState<string | null>(null) // null: as saved
  const value = typed ?? given
  const changed = value.trim() !== given

  async function save(name: string): Promise<void> {
    if (await run(() => setSessionName(session, name))) {
      await queryClient.invalidateQueries({ queryKey: queryKeys.workspace })
      setTyped(null)
    }
  }

  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (changed) {
          void save(value.trim())
        }
      }}
    >
      <Input
        variant="secondary"
        className="min-w-0 flex-1"
        aria-label={t('workspace.sessionName')}
        placeholder={given === '' && title !== null ? title : t('workspace.sessionNameHint')}
        maxLength={MAX_SESSION_NAME_LENGTH}
        value={value}
        onChange={(event) => {
          setTyped(event.target.value)
        }}
      />
      <Button type="submit" size="sm" variant="secondary" isDisabled={!changed}>
        {t('workspace.sessionNameSave')}
      </Button>
      {given === '' ? null : (
        <Button
          size="sm"
          variant="ghost"
          onPress={() => {
            void save('')
          }}
        >
          {t('workspace.sessionNameReset')}
        </Button>
      )}
    </form>
  )
}

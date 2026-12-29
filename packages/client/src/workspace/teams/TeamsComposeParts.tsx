import type { TeamsMention, TeamsMessage, TeamsPerson } from '@workmate/core'
import { editMessage, replyToThread } from '../../api/teamsApi.js'
import { t } from '../../i18n.js'
import { TeamsComposer } from './TeamsComposer.js'
import { loadMessage } from './teamsComposerDom.js'
import { teamsDrafts } from './teamsDrafts.js'
import { useTestImages } from './TestImagesButton.js'
import type { SendAction } from './teamsSend.js'

interface ReplyBoxProps {
  readonly ticket: string
  readonly conversationId: string
  readonly rootId: string | null
  readonly people: readonly TeamsPerson[]
  readonly label: string
  readonly locked: boolean
  readonly send: SendAction
  readonly draftKey?: string // the composer keeps its text under this key, a prepared reply included
  readonly loaded?: LoadedReply | null // a prepared reply; a new one remounts the composer
}

export interface LoadedReply {
  readonly id: number
  readonly html: string
  readonly mentions: readonly TeamsMention[]
}

export function TeamsReplyBox({
  ticket,
  conversationId,
  rootId,
  people,
  label,
  locked,
  send,
  draftKey,
  loaded = null,
}: ReplyBoxProps): React.JSX.Element {
  // With a draft key the prepared reply comes from the kept draft: sent or cleared, it must not come back.
  const initial = draftKey === undefined ? loaded : null
  // The test screenshots stay at hand in every reply, not only in the first post.
  const testImages = useTestImages(ticket)
  return (
    <TeamsComposer
      key={`${conversationId}:${String(loaded?.id ?? 0)}`}
      mode="reply"
      initialHtml={initial?.html ?? ''}
      initialMentions={initial?.mentions ?? []}
      {...(draftKey === undefined ? {} : { draftKey })}
      people={people}
      label={label}
      submitLabel={t('teams.send')}
      locked={locked}
      testImages={testImages}
      onSend={(draft, _subject, confirm) =>
        send(() => replyToThread(ticket, { conversationId, rootId, draft, confirm }))
      }
    />
  )
}

interface EditBoxProps {
  readonly ticket: string
  readonly conversationId: string
  readonly message: TeamsMessage
  readonly isRoot: boolean // the root of a channel post also has a subject
  readonly people: readonly TeamsPerson[]
  readonly locked: boolean
  readonly send: SendAction
  readonly onClose: () => void
}

// A message of mine turned into a composer in place.
export function TeamsEditBox({
  ticket,
  conversationId,
  message,
  isRoot,
  people,
  locked,
  send,
  onClose,
}: EditBoxProps): React.JSX.Element {
  const loaded = loadMessage(message)
  const draftKey = `${ticket}:${conversationId}:edit:${message.id}`
  const testImages = useTestImages(ticket)
  return (
    <TeamsComposer
      mode="edit"
      people={people}
      label={t('teams.editMessage')}
      submitLabel={t('teams.save')}
      initialHtml={loaded.html}
      initialMentions={loaded.mentions}
      withSubject={isRoot}
      initialSubject={message.subject ?? ''}
      locked={locked}
      testImages={testImages}
      draftKey={draftKey}
      onCancel={() => {
        teamsDrafts.forget(draftKey)
        onClose()
      }}
      onSend={async (draft, subject) => {
        const outcome = await send(() =>
          editMessage(ticket, {
            conversationId,
            messageId: message.id,
            subject: isRoot ? subject : null,
            draft,
          }),
        )
        if (outcome.ok) {
          onClose()
        }
        return outcome
      }}
    />
  )
}

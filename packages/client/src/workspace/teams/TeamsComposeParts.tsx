import type { TeamsMention, TeamsMessage, TeamsPerson } from '@workday/core'
import { editMessage, replyToThread } from '../../api/teamsApi.js'
import { t } from '../../i18n.js'
import { TeamsComposer } from './TeamsComposer.js'
import { loadMessage } from './teamsComposerDom.js'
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
  loaded = null,
}: ReplyBoxProps): React.JSX.Element {
  // The test screenshots stay at hand in every reply, not only in the first post.
  const testImages = useTestImages(ticket)
  return (
    <TeamsComposer
      key={`${conversationId}:${String(loaded?.id ?? 0)}`}
      mode="reply"
      initialHtml={loaded?.html ?? ''}
      initialMentions={loaded?.mentions ?? []}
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
      onCancel={onClose}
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

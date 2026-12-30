import { guardHtmlLinks } from '../../ui/ctrlLink.js'
import { Ellipsis, FaceSmile } from '@gravity-ui/icons'
import { Button, Card } from '@heroui/react'
import { canReact, isEditable, QUICK_REACTION_KEYS, type TeamsMessage } from '@workmate/core'
import { useMemo, useState } from 'react'
import { formatShortDate, getLanguage, t } from '../../i18n.js'
import { useTouch } from '../../shell/useNarrow.js'
import { ConfirmDialog } from '../../ui/ConfirmDialog.js'
import { Tip } from '../../ui/Tip.js'
import { nameColor, renderTeamsHtml } from './teamsContent.js'
import { TeamsEmoji } from './TeamsEmoji.js'

export interface TeamsMessageRowProps {
  readonly message: TeamsMessage
  readonly myId: string
  readonly timeZone: string
  readonly locked: boolean // a write is running: the reaction buttons wait for it
  readonly onReact: (key: string) => void
  readonly onAskClaude: () => void
  readonly onEdit: () => void
  readonly onDelete: () => void
}

function sameId(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase()
}

export function TeamsMessageRow({
  message,
  myId,
  timeZone,
  locked,
  onReact,
  onAskClaude,
  onEdit,
  onDelete,
}: TeamsMessageRowProps): React.JSX.Element {
  const [confirming, setConfirming] = useState(false)
  // A finger cannot hover: there a button on the message opens the same actions under it.
  const touch = useTouch()
  const [acting, setActing] = useState(false)
  // The reactions wait behind one button: in the bar itself, a press meant for another button sent one.
  const [reacting, setReacting] = useState(false)
  const html = useMemo(
    () => renderTeamsHtml(message.content, message.isPlainText, true),
    [message.content, message.isPlainText],
  )
  const own = sameId(message.senderId, myId)
  const sentAt = new Date(message.sentAt)
  const language = getLanguage()
  const time = formatShortDate(sentAt, language, timeZone)

  function act(action: () => void): void {
    setActing(false)
    setReacting(false)
    action()
  }
  const actions = (
    <>
      {/* They open to the left of their button, so nothing under the pointer moves. */}
      {reacting
        ? QUICK_REACTION_KEYS.map((key) => (
            <Button
              key={key}
              isIconOnly
              variant="ghost"
              size="sm"
              aria-label={t('teams.react', { key })}
              isDisabled={locked}
              onPress={() => {
                act(() => {
                  onReact(key)
                })
              }}
            >
              <TeamsEmoji reaction={key} />
            </Button>
          ))
        : null}
      <Tip className="flex" content={t('teams.addReaction')}>
        <Button
          isIconOnly
          variant="ghost"
          size="sm"
          aria-label={t('teams.addReaction')}
          aria-expanded={reacting}
          onPress={() => {
            setReacting(!reacting)
          }}
        >
          <FaceSmile aria-hidden="true" />
        </Button>
      </Tip>
      <Button
        variant="ghost"
        size="sm"
        onPress={() => {
          act(onAskClaude)
        }}
      >
        {t('teams.askClaude')}
      </Button>
      {own && isEditable(message) ? (
        <Button
          variant="ghost"
          size="sm"
          onPress={() => {
            act(onEdit)
          }}
        >
          {t('teams.edit')}
        </Button>
      ) : null}
      {own ? (
        <Button
          variant="ghost"
          size="sm"
          onPress={() => {
            act(() => {
              setConfirming(true)
            })
          }}
        >
          {t('teams.delete')}
        </Button>
      ) : null}
    </>
  )

  return (
    <Card
      className="group relative flex-row gap-2 p-3"
      data-message-id={message.id}
      onMouseLeave={() => {
        setReacting(false)
      }}
    >
      <span
        className="grid size-7 flex-none place-items-center rounded-full font-semibold text-white"
        style={{ background: nameColor(message.senderName) }}
        aria-hidden="true"
      >
        {message.senderName.slice(0, 1).toUpperCase()}
      </span>
      <div className="min-w-0 flex-1">
        <header className="flex items-baseline gap-2">
          <strong className="text-sm font-medium">{message.senderName}</strong>
          <span className="text-xs text-muted">{time}</span>
          {message.editedAt === null ? null : (
            <span className="text-xs text-muted">{t('teams.edited')}</span>
          )}
          {touch ? (
            <Button
              isIconOnly
              variant="ghost"
              size="sm"
              className="-my-2 ml-auto self-center"
              aria-label={t('teams.messageActions')}
              aria-expanded={acting}
              onPress={() => {
                setActing(!acting)
              }}
            >
              <Ellipsis />
            </Button>
          ) : null}
        </header>
        {message.subject === null || message.subject === '' ? null : (
          <h2 className="heading-sub my-0.5">{message.subject}</h2>
        )}
        <div
          className="teams-content text-sm"
          onClick={(event) => {
            guardHtmlLinks(event)
          }}
          dangerouslySetInnerHTML={{ __html: html }}
        />
        {message.files.length === 0 ? null : (
          <div className="mt-1 flex flex-wrap gap-1">
            {message.files.map((file) => (
              <Button
                key={file.url}
                variant="secondary"
                size="sm"
                className="max-w-full min-w-0"
                onPress={() => {
                  window.open(file.url, '_blank', 'noopener')
                }}
              >
                <span className="truncate">{file.fileName}</span>
              </Button>
            ))}
          </div>
        )}
        {message.reactions.length === 0 ? null : (
          <div className="mt-1 flex flex-wrap gap-1">
            {message.reactions.map((reaction) => (
              <Button
                key={reaction.key}
                variant={
                  reaction.userMris.some((mri) => sameId(mri, myId)) ? 'secondary' : 'outline'
                }
                size="sm"
                className="h-6 min-w-0 gap-1 rounded-md px-2"
                isDisabled={locked || !canReact(message, reaction.key)}
                onPress={() => {
                  onReact(reaction.key)
                }}
              >
                <TeamsEmoji reaction={reaction.key} />
                <span>{reaction.userMris.length}</span>
              </Button>
            ))}
          </div>
        )}
        {touch && acting ? (
          <div className="mt-2 flex flex-wrap items-center gap-0.5 rounded-lg bg-surface-secondary p-1">
            {actions}
          </div>
        ) : null}
      </div>
      {touch ? null : (
        <div className="absolute right-1.5 top-1.5 hidden items-center gap-0.5 rounded-lg bg-overlay shadow-overlay group-focus-within:flex group-hover:flex">
          {actions}
        </div>
      )}
      {confirming ? (
        <ConfirmDialog
          message={t('teams.deleteThisMessageFromTeams')}
          confirmLabel={t('teams.delete')}
          onConfirm={() => {
            setConfirming(false)
            onDelete()
          }}
          onCancel={() => {
            setConfirming(false)
          }}
        />
      ) : null}
    </Card>
  )
}

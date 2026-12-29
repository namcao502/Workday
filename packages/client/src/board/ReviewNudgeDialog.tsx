import { Button, Modal } from '@heroui/react'
import { useQueryClient } from '@tanstack/react-query'
import { buildReviewNudge, resolvePostLead, toPlainText, type ReviewWait } from '@workmate/core'
import { useState } from 'react'
import { useSettings } from '../api/useSettings.js'
import { actionErrorText, useRepoLabels, useWorkActions } from '../api/useWork.js'
import { t } from '../i18n.js'
import { MessageToCopy } from './MessageToCopy.js'
import { SkeletonRows } from '../ui/Skeleton.js'
import { TeamsReplyBox } from '../workspace/teams/TeamsComposeParts.js'
import {
  composeLabel,
  ConversationSelect,
  optionsOf,
  shownConversationId,
} from '../workspace/teams/TeamsPanels.js'
import { outcomeOf, type SendAction } from '../workspace/teams/teamsSend.js'
import { useTeamsRead } from '../workspace/teams/useTeams.js'
import { useNudged } from './useNudged.js'

interface NudgeBodyProps {
  readonly wait: ReviewWait
  readonly onSent: () => Promise<void>
}

// The reminder in the ticket's Teams thread, ready to edit and send; without a thread, a text to copy.
function NudgeBody({ wait, onSent }: NudgeBodyProps): React.JSX.Element {
  const { ticketKey } = wait
  const queryClient = useQueryClient()
  const settings = useSettings()
  const repoLabels = useRepoLabels()
  const [conversation, setConversation] = useState('')
  const [writing, setWriting] = useState(false)
  const { data: view, isError } = useTeamsRead(ticketKey, conversation, { visible: true, writing })

  const send: SendAction = async (action) => {
    setWriting(true)
    try {
      const outcome = outcomeOf(await action())
      if (outcome.ok) {
        await queryClient.invalidateQueries({ queryKey: ['teams', ticketKey] })
        await onSent()
      }
      return outcome
    } catch (error: unknown) {
      return { ok: false, message: actionErrorText(error), uncertain: true }
    } finally {
      setWriting(false)
    }
  }

  // The lead's name comes from the settings, and the composer takes its text once: wait for both.
  if (settings.isPending || (view === undefined && !isError) || view?.state === 'searching') {
    return <SkeletonRows label={t('teams.loading')} rows={3} />
  }
  const leadName = settings.data?.config.teams.postLeadName ?? null
  const options = view === undefined ? [] : optionsOf(view)
  const id = view === undefined ? '' : shownConversationId(view)
  const picker =
    options.length < 2 ? null : (
      // In a row of its own: the select grows along its flex parent, which here is a column.
      <div className="flex">
        <ConversationSelect options={options} value={id} pending={[]} onChange={setConversation} />
      </div>
    )
  if (view?.state !== 'thread') {
    return (
      <>
        {picker}
        <p className="m-0 text-sm text-muted">
          {view?.state === 'notPosted' ? t('board.noTeamsPost') : t('board.teamsUnavailable')}
        </p>
        <MessageToCopy text={toPlainText(buildReviewNudge(wait, null, repoLabels).html, false)} />
      </>
    )
  }
  const nudge = buildReviewNudge(wait, resolvePostLead(view.people, leadName), repoLabels)
  return (
    <>
      {picker}
      <TeamsReplyBox
        ticket={ticketKey}
        conversationId={view.conversationId}
        rootId={view.thread.isChat ? null : view.thread.rootId}
        people={view.people}
        label={composeLabel(
          view,
          options.find((option) => option.id === id),
        )}
        locked={writing}
        send={send}
        loaded={{ id: 1, ...nudge }}
      />
    </>
  )
}

export function ReviewNudgeDialog({
  wait,
  onClose,
}: {
  readonly wait: ReviewWait
  readonly onClose: () => void
}): React.JSX.Element {
  const actions = useWorkActions()
  const markNudged = useNudged()
  const [problem, setProblem] = useState<string | null>(null)

  async function finish(call: () => Promise<void>): Promise<void> {
    try {
      await call()
      onClose()
    } catch (error: unknown) {
      setProblem(actionErrorText(error))
    }
  }

  return (
    <Modal.Backdrop
      isOpen
      onOpenChange={(open) => {
        if (!open) {
          onClose()
        }
      }}
    >
      <Modal.Container>
        <Modal.Dialog
          aria-label={t('board.remindFor', { key: wait.ticketKey })}
          className="sm:max-w-2xl"
        >
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>{t('board.remindFor', { key: wait.ticketKey })}</Modal.Heading>
          </Modal.Header>
          <Modal.Body className="flex flex-col gap-3">
            <NudgeBody
              wait={wait}
              // Sent: there is nothing to undo, so it is only marked.
              onSent={() => finish(() => actions.nudged(wait.ticketKey))}
            />
            {problem === null ? null : (
              <p role="alert" className="m-0 text-sm text-danger">
                {problem}
              </p>
            )}
            <Button
              size="sm"
              variant="ghost"
              className="self-start"
              onPress={() => {
                void finish(() => markNudged([wait.ticketKey]))
              }}
            >
              {t('board.alreadyReminded')}
            </Button>
          </Modal.Body>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  )
}

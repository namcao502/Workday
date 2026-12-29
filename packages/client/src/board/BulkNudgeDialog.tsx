import { Button, Checkbox, CheckboxGroup, Label, Modal } from '@heroui/react'
import { buildNudgeText, type ReviewWait } from '@workmate/core'
import { useState } from 'react'
import { actionErrorText, useRepoLabels } from '../api/useWork.js'
import { t } from '../i18n.js'
import { MessageToCopy } from './MessageToCopy.js'
import { useNudged } from './useNudged.js'
import { waitingTitle } from './todoText.js'

// One message for several tickets, to paste where the reviewer reads: a reply per ticket would be as many pings.
export function BulkNudgeDialog({
  waits,
  onClose,
}: {
  readonly waits: readonly ReviewWait[]
  readonly onClose: () => void
}): React.JSX.Element {
  const repoLabels = useRepoLabels()
  const markNudged = useNudged()
  const [picked, setPicked] = useState<readonly string[]>(waits.map((wait) => wait.ticketKey))
  const [problem, setProblem] = useState<string | null>(null)
  const chosen = waits.filter((wait) => picked.includes(wait.ticketKey))

  async function mark(): Promise<void> {
    try {
      await markNudged(chosen.map((wait) => wait.ticketKey))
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
        <Modal.Dialog aria-label={t('board.remindTogether')} className="sm:max-w-2xl">
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>{t('board.remindTogether')}</Modal.Heading>
          </Modal.Header>
          <Modal.Body className="flex flex-col gap-3">
            <CheckboxGroup
              variant="secondary"
              aria-label={t('board.remindTogether')}
              value={[...picked]}
              onChange={setPicked}
              className="max-h-56 overflow-y-auto"
            >
              {waits.map((wait) => (
                <Checkbox key={wait.ticketKey} value={wait.ticketKey}>
                  <Checkbox.Content>
                    <Checkbox.Control>
                      <Checkbox.Indicator />
                    </Checkbox.Control>
                    <Label>{`${wait.ticketKey} - ${waitingTitle(wait)}`}</Label>
                  </Checkbox.Content>
                </Checkbox>
              ))}
            </CheckboxGroup>
            {chosen.length === 0 ? null : (
              <MessageToCopy text={buildNudgeText(chosen, repoLabels)} />
            )}
            {problem === null ? null : (
              <p role="alert" className="m-0 text-sm text-danger">
                {problem}
              </p>
            )}
          </Modal.Body>
          <Modal.Footer>
            <Button
              variant="primary"
              isDisabled={chosen.length === 0}
              onPress={() => {
                void mark()
              }}
            >
              {t('board.markReminded', { count: String(chosen.length) })}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  )
}

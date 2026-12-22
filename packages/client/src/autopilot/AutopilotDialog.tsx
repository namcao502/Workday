import { Button, Modal } from '@heroui/react'
import type { AutopilotProposal, AutopilotRequest } from '@workday/core'
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { chooseAutopilot, useAutopilot, type AutopilotChoice } from '../api/autopilotApi.js'
import { queryKeys } from '../api/client.js'
import { useAccess } from '../api/useMe.js'
import { useSettings } from '../api/useSettings.js'
import { t } from '../i18n.js'
import { formatWhen } from '../schedules/scheduleFormat.js'
import { SkeletonRows } from '../ui/Skeleton.js'
import { actionText, decisionText, detailText } from './autopilotText.js'

// The worktree's repo or the day's tickets as text; a failed build as a link to its PR.
function Detail({ proposal }: { readonly proposal: AutopilotProposal }): React.JSX.Element | null {
  if (proposal.action === 'fixBuild' && proposal.detail !== undefined) {
    return (
      <a className="underline" href={proposal.detail} target="_blank" rel="noopener noreferrer">
        {t('autopilot.openPr')}
      </a>
    )
  }
  const text = detailText(proposal)
  return text === null ? null : <span className="text-muted">({text})</span>
}

interface RequestRowProps {
  readonly request: AutopilotRequest
  readonly timeZone: string
  readonly canAct: boolean
  readonly onChoose: (id: number, choice: AutopilotChoice) => void
}

function RequestRow({ request, timeZone, canAct, onChoose }: RequestRowProps): React.JSX.Element {
  const asked = request.status === 'asked'
  return (
    <li className="flex flex-wrap items-center gap-2" data-request={request.id}>
      <span className="font-medium">{request.ticketKey}</span>
      <span className="min-w-0 flex-1 text-sm">
        {actionText(request.action)} <Detail proposal={request} />
      </span>
      <span className="text-xs text-muted">{formatWhen(request.at, timeZone)}</span>
      {asked && canAct ? (
        <span className="flex gap-2">
          <Button
            size="sm"
            onPress={() => {
              onChoose(request.id, 'approve')
            }}
          >
            {t('autopilot.approve')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onPress={() => {
              onChoose(request.id, 'skip')
            }}
          >
            {t('autopilot.skip')}
          </Button>
        </span>
      ) : null}
      {asked ? null : (
        <span className="w-full text-xs text-muted">{t('autopilot.queuedNote')}</span>
      )}
    </li>
  )
}

// The agent's requests waiting for the user, then its recent decisions. Opened from a notice on the PC or a phone.
export function AutopilotDialog({ onClose }: { readonly onClose: () => void }): React.JSX.Element {
  const query = useAutopilot(true)
  const queryClient = useQueryClient()
  const access = useAccess()
  const timeZone = useSettings().data?.config.timeZone ?? 'UTC'
  const [message, setMessage] = useState<string | null>(null)

  async function choose(id: number, choice: AutopilotChoice): Promise<void> {
    setMessage(null)
    try {
      queryClient.setQueryData(queryKeys.autopilot, await chooseAutopilot(id, choice))
    } catch {
      setMessage(t('autopilot.gone'))
      await queryClient.invalidateQueries({ queryKey: queryKeys.autopilot })
    }
  }

  let body: React.JSX.Element
  if (query.isError) {
    body = (
      <p role="alert" className="text-sm text-danger">
        {t('autopilot.loadFailed')}
      </p>
    )
  } else if (query.data === undefined) {
    body = <SkeletonRows label={t('api.loadingTheAgent')} rows={3} />
  } else {
    const { requests, log } = query.data
    body = (
      <div className="flex flex-col gap-4">
        <section aria-label={t('autopilot.waiting')} className="flex flex-col gap-2">
          <h3 className="heading-card">{t('autopilot.waiting')}</h3>
          {requests.length === 0 ? (
            <p className="text-sm text-muted">{t('autopilot.nothingWaiting')}</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {requests.map((request) => (
                <RequestRow
                  key={request.id}
                  request={request}
                  timeZone={timeZone}
                  canAct={access.canAct('board')}
                  onChoose={(id, choice) => {
                    void choose(id, choice)
                  }}
                />
              ))}
            </ul>
          )}
        </section>
        <section aria-label={t('autopilot.log')} className="flex flex-col gap-2">
          <h3 className="heading-card">{t('autopilot.log')}</h3>
          {log.length === 0 ? (
            <p className="text-sm text-muted">{t('autopilot.noDecisions')}</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm">
              {log.map((entry, index) => (
                <li key={`${entry.at}-${String(index)}`} className="flex flex-wrap gap-2">
                  <span className="text-xs text-muted tabular-nums">
                    {formatWhen(entry.at, timeZone)}
                  </span>
                  <span className="font-medium">{decisionText(entry.decision)}</span>
                  <span>{entry.ticketKey}</span>
                  <span className="text-muted">
                    {actionText(entry.action)} <Detail proposal={entry} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    )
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
        <Modal.Dialog aria-label={t('autopilot.title')} className="sm:max-w-2xl">
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>{t('autopilot.title')}</Modal.Heading>
            <p className="text-sm text-muted">{t('autopilot.intro')}</p>
          </Modal.Header>
          <Modal.Body>
            {body}
            {message === null ? null : (
              <p role="alert" className="mt-2 text-sm text-danger">
                {message}
              </p>
            )}
          </Modal.Body>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  )
}

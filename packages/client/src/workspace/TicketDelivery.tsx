import type { DevDeploy, TicketPr } from '@workmate/core'
import { t } from '../i18n.js'
import { Tip } from '../ui/Tip.js'

const STATE = 'flex items-center gap-1.5 text-sm'

function Running({ text }: { readonly text: string }): React.JSX.Element {
  return (
    <span className={`${STATE} text-muted`}>
      <span
        className="size-3 flex-none rounded-full border-2 border-accent border-t-transparent motion-safe:animate-spin"
        aria-hidden="true"
      />
      {text}
    </span>
  )
}

function DeployState({ deploy }: { readonly deploy: DevDeploy }): React.JSX.Element {
  switch (deploy.state) {
    case 'deploying':
      return <Running text={t('workspace.deployRunning')} />
    case 'deployed':
      return <span className={`${STATE} text-success`}>{t('workspace.deployDone')}</span>
    case 'failed': {
      const build = deploy.failedBuild
      return build === null ? (
        <span className={`${STATE} text-danger`}>{t('workspace.deployFailed')}</span>
      ) : (
        <Tip className="flex" content={build.pipelineName}>
          <a
            className={`${STATE} text-danger hover:underline`}
            href={build.url}
            target="_blank"
            rel="noopener noreferrer"
          >
            {t('workspace.deployFailed')}
          </a>
        </Tip>
      )
    }
  }
}

interface TicketDeliveryProps {
  readonly prs: readonly TicketPr[]
  readonly deploy: DevDeploy | undefined
}

// Beside the PR button: a build still running, and how far the merged dev PRs got. A failed build is the button's own state.
export function TicketDelivery({ prs, deploy }: TicketDeliveryProps): React.JSX.Element {
  const isBuilding = prs.some(({ pr }) => pr.status === 'active' && pr.build === 'running')
  return (
    <>
      {isBuilding ? <Running text={t('board.buildRunning')} /> : null}
      {deploy === undefined ? null : <DeployState deploy={deploy} />}
    </>
  )
}

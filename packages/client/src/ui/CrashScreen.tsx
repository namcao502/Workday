import { Button } from '@heroui/react'
import { useEffect, useState } from 'react'
import { send } from '../api/client.js'
import { t } from '../i18n.js'
import { isRecord } from '../json.js'
import { isDesktopShell, requestServerRestart } from '../shell/desktopHost.js'

// A server from before this check sends no `outdated`, which makes it the old one as well.
async function isServerOutdated(): Promise<boolean> {
  const { ok, body } = await send('GET', '/api/health')
  return ok && isRecord(body) && body['outdated'] !== false
}

interface CrashScreenProps {
  readonly error: Error
  readonly onRetry: () => void
}

// Says why the screen broke when that is known: a server still on the old build sends less than the new page reads.
export function CrashScreen({ error, onRetry }: CrashScreenProps): React.JSX.Element {
  const [outdated, setOutdated] = useState(false)
  useEffect(() => {
    isServerOutdated().then(setOutdated, (reason: unknown) => {
      console.error('Could not check the version of the server', reason)
    })
  }, [])
  const canRestart = outdated && isDesktopShell()
  return (
    <div role="alert" className="m-auto flex max-w-md flex-col items-center gap-3 p-8 text-center">
      <h2 className="heading-card">
        {t(outdated ? 'app.serverOutdatedTitle' : 'app.appCrashedTitle')}
      </h2>
      <p className="text-sm text-muted">
        {t(outdated ? 'app.serverOutdatedHint' : 'app.appCrashedHint')}
      </p>
      <code className="max-w-full text-xs break-words text-muted select-text">
        {`${error.name}: ${error.message}`}
      </code>
      <div className="flex gap-2">
        <Button variant="secondary" onPress={onRetry}>
          {t('app.tryAgain')}
        </Button>
        <Button
          variant={canRestart ? 'secondary' : 'primary'}
          onPress={() => {
            window.location.reload()
          }}
        >
          {t('app.reload')}
        </Button>
        {canRestart ? (
          <Button variant="primary" onPress={requestServerRestart}>
            {t('app.restartServer')}
          </Button>
        ) : null}
      </div>
    </div>
  )
}

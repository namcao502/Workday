import { TriangleExclamation } from '@gravity-ui/icons'
import { actionErrorText } from '../api/useWork.js'
import { t } from '../i18n.js'
import { EmptyState } from './EmptyState.js'

interface LoadErrorProps {
  readonly error: unknown
  readonly onRetry: () => void
}

// A page whose main read failed: says why and retries, instead of leaving the skeleton up.
export function LoadError({ error, onRetry }: LoadErrorProps): React.JSX.Element {
  return (
    <EmptyState
      icon={<TriangleExclamation aria-hidden="true" />}
      message={t('ui.couldNotLoadThisPage', { reason: actionErrorText(error) })}
      action={{ label: t('ui.retry'), onPress: onRetry }}
    />
  )
}

import { Button } from '@heroui/react'
import { useAccess } from '../api/useMe.js'
import { isLatest, useVersion } from '../api/useVersion.js'
import { t } from '../i18n.js'
import { navigateToSettings } from '../settings/settingsNav.js'

// Only while something newer waits, and only on the PC, where it can be installed. Settings says what to do.
export function UpdatePill(): React.JSX.Element | null {
  const { data } = useVersion()
  const isLocal = useAccess().mode === 'local'
  if (!isLocal || data === undefined || isLatest(data)) {
    return null
  }
  return (
    <Button
      size="sm"
      variant="secondary"
      className="max-[719px]:hidden"
      onPress={() => {
        navigateToSettings('version')
      }}
    >
      <span aria-hidden="true" className="size-2 rounded-full bg-accent" />
      {t('version.pill')}
    </Button>
  )
}

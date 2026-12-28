import { Button } from '@heroui/react'
import { useAccess } from '../api/useMe.js'
import { openProjectInVsCode } from '../api/workspaceApi.js'
import { t } from '../i18n.js'
import { Tip } from '../ui/Tip.js'
import type { FileRef } from './GroupTrees.js'

// Opens the tab's project in VS Code, on the file being viewed when there is one.
export function VsCodeButton({
  tabId,
  file,
}: {
  readonly tabId: string
  readonly file: FileRef | null
}): React.JSX.Element | null {
  // VS Code opens on the PC, so a phone gets no button for it.
  if (useAccess().mode === 'remote') {
    return null
  }
  const name = file?.path.split('/').at(-1)
  return (
    <Tip
      className="shrink-0"
      content={
        name === undefined
          ? t('workspace.openProjectInVsCode')
          : t('workspace.openProjectAndFileInVsCode', { name })
      }
    >
      <Button
        variant="secondary"
        onPress={() => {
          void openProjectInVsCode(tabId, file)
        }}
      >
        VS Code
      </Button>
    </Tip>
  )
}

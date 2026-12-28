import { useEffect } from 'react'
import type { FileRef } from './GroupTrees.js'

// Tells the pane which file a view shows, for its VS Code button; none once the view is gone.
export function useReportFile(
  file: FileRef | null,
  onFile: ((file: FileRef | null) => void) | undefined,
): void {
  const group = file?.group
  const path = file?.path
  useEffect(() => {
    onFile?.(group === undefined || path === undefined ? null : { group, path })
    return () => {
      onFile?.(null)
    }
  }, [group, path, onFile])
}

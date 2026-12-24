import { t } from '../i18n.js'
import { useWorkActions } from '../api/useWork.js'
import { offerUndo } from '../ui/undo.js'

// Marks the tickets' reviewers as reminded, with an Undo that brings the to-dos back.
export function useNudged(): (keys: readonly string[]) => Promise<void> {
  const actions = useWorkActions()
  return async (keys) => {
    await Promise.all(keys.map((key) => actions.nudged(key)))
    offerUndo(t('board.markedReminded', { keys: keys.join(', ') }), () =>
      Promise.all(keys.map((key) => actions.undoNudged(key))),
    )
  }
}

import { Button, TextArea } from '@heroui/react'
import { t } from '../i18n.js'
import { useTouch } from '../shell/useNarrow.js'
import { forgetKept, useKeptState } from '../useKeptState.js'

const HALF_WIDTH_PX = 160 // of w-72, with a margin to the screen edge
const HEIGHT_PX = 170

interface NoteBoxProps {
  readonly scope: string // the Claude session: half-typed text is kept per session and passage
  readonly passage: string
  readonly top: number
  readonly left: number // the middle of the passage
  readonly onAdd: (comment: string) => void
  readonly onCancel: () => void
}

// Where the comment on a selected passage is typed, next to it. Enter adds the note, Esc drops it.
export function NoteBox({
  scope,
  passage,
  top,
  left,
  onAdd,
  onCancel,
}: NoteBoxProps): React.JSX.Element {
  const touch = useTouch()
  const draftKey = `note:${scope}:${passage}`
  const [comment, setComment] = useKeptState(draftKey, '')
  function add(): void {
    forgetKept(draftKey)
    onAdd(comment.trim())
  }
  function cancel(): void {
    forgetKept(draftKey)
    onCancel()
  }
  const ready = comment.trim() !== ''
  const x = Math.max(HALF_WIDTH_PX, Math.min(left, window.innerWidth - HALF_WIDTH_PX))
  const y = Math.max(8, Math.min(top, window.innerHeight - HEIGHT_PX))
  return (
    <div
      role="dialog"
      aria-label={t('workspace.note')}
      className="fixed z-50 flex w-72 -translate-x-1/2 flex-col gap-2 rounded-lg bg-surface p-2 shadow-overlay"
      style={{ top: y, left: x }}
    >
      <span className="line-clamp-2 border-l-2 border-separator pl-2 text-xs text-muted">
        {passage}
      </span>
      <TextArea
        autoFocus
        fullWidth
        variant="secondary"
        rows={2}
        className="resize-none"
        aria-label={t('workspace.noteComment')}
        placeholder={t('workspace.notePlaceholder')}
        value={comment}
        onChange={(event) => {
          setComment(event.target.value)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation()
            cancel()
          } else if (
            event.key === 'Enter' &&
            !event.shiftKey &&
            !touch &&
            !event.nativeEvent.isComposing
          ) {
            event.preventDefault()
            if (ready) {
              add()
            }
          }
        }}
      />
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="secondary" onPress={cancel}>
          {t('workspace.cancel')}
        </Button>
        <Button size="sm" isDisabled={!ready} onPress={add}>
          {t('workspace.addNote')}
        </Button>
      </div>
    </div>
  )
}

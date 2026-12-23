import { CloseButton } from '@heroui/react'
import { t } from '../i18n.js'
import { setNotes, type ChatNote } from './chatNotes.js'

// The notes waiting above the input: each can still be reworded or dropped before the message takes them along.
export function NoteList({
  session,
  notes,
}: {
  readonly session: string
  readonly notes: readonly ChatNote[]
}): React.JSX.Element | null {
  if (notes.length === 0) {
    return null
  }
  return (
    <section
      aria-label={t('workspace.notes')}
      className="flex flex-col gap-1 rounded-lg border border-separator bg-surface p-2"
    >
      <span className="text-xs text-muted">
        {t('workspace.notesWaiting', { count: String(notes.length) })}
      </span>
      <ul className="flex max-h-48 flex-col gap-1 overflow-auto">
        {notes.map((note) => (
          <li key={note.id} className="flex items-start gap-2 rounded-lg bg-accent-soft px-2 py-1">
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-xs text-muted">{note.where ?? note.passage}</span>
              <input
                className="w-full bg-transparent text-sm outline-none focus-visible:underline"
                aria-label={t('workspace.noteComment')}
                value={note.comment}
                onChange={(event) => {
                  const comment = event.target.value
                  setNotes(
                    session,
                    notes.map((item) => (item.id === note.id ? { ...item, comment } : item)),
                  )
                }}
              />
            </div>
            <CloseButton
              className="size-6 shrink-0 bg-transparent pointer-coarse:size-10"
              aria-label={t('workspace.removeNote')}
              onPress={() => {
                setNotes(
                  session,
                  notes.filter((item) => item.id !== note.id),
                )
              }}
            />
          </li>
        ))}
      </ul>
    </section>
  )
}

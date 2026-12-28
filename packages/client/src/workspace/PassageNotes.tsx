import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { t } from '../i18n.js'
import { addNote, useChatNotes } from './chatNotes.js'
import { NoteBox } from './NoteBox.js'
import type { Passage } from './passage.js'
import { SelectionQuote, type Locate } from './SelectionQuote.js'

const LINE_NUMBER = '.diff-number, .code-number'

interface OpenBox extends Passage {
  readonly top: number
  readonly left: number
}

interface PassageNotesProps {
  readonly session: string // the Claude session the notes go to
  readonly target: React.RefObject<HTMLElement | null> // what shows the file or diff
  readonly locate: Locate // the passage a selection covers
}

// Notes on a file or diff: on a selection, or on one line by a click on its number (which a phone does best).
export function PassageNotes({ session, target, locate }: PassageNotesProps): React.JSX.Element {
  const [box, setBox] = useState<OpenBox | null>(null)

  useEffect(() => {
    const element = target.current
    function onClick(event: MouseEvent): void {
      const cell = event.target instanceof Element ? event.target.closest(LINE_NUMBER) : null
      if (cell === null) {
        return
      }
      const range = document.createRange()
      range.selectNodeContents(cell)
      const passage = locate(range)
      if (passage !== null) {
        const { bottom, right } = cell.getBoundingClientRect()
        setBox({ ...passage, top: bottom, left: right })
      }
    }
    element?.addEventListener('click', onClick)
    return () => {
      element?.removeEventListener('click', onClick)
    }
  }, [target, locate])

  return (
    <>
      <SelectionQuote
        scope={session}
        list={target}
        locate={locate}
        onNote={(note) => {
          addNote(session, note)
        }}
      />
      {box === null
        ? null
        : createPortal(
            <NoteBox
              key={box.where}
              scope={session}
              passage={box.where}
              top={box.top}
              left={box.left}
              onAdd={(comment) => {
                addNote(session, { where: box.where, passage: box.text, comment })
                setBox(null)
              }}
              onCancel={() => {
                setBox(null)
              }}
            />,
            document.body,
          )}
    </>
  )
}

// How many notes wait: the list itself is above the chat's input, which a phone does not show next to a file.
export function NoteCount({ session }: { readonly session: string }): React.JSX.Element | null {
  const count = useChatNotes(session).length
  return count === 0 ? null : (
    <span className="shrink-0 text-xs text-muted" role="status">
      {t('workspace.noteCount', { count: String(count) })}
    </span>
  )
}

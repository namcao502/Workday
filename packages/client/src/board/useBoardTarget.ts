import type { BoardRow } from '@workmate/core'
import { useEffect, useState } from 'react'
import { currentHash, replaceHash } from '../shell/appHash.js'
import { boardTargetFromHash, type BoardTarget } from '../shell/pages.js'
import { viewOfRow, type BoardViewId } from './boardView.js'

const SCROLL_DELAY_MS = 100

// Scrolls to the board row of a ticket once its tab has rendered; a missing row is not an error.
function scrollToTicket(key: string): void {
  window.setTimeout(() => {
    for (const element of document.querySelectorAll('[data-ticket-key]')) {
      if (element.getAttribute('data-ticket-key') === key) {
        element.scrollIntoView({ block: 'center' })
        return
      }
    }
  }, SCROLL_DELAY_MS)
}

// A notice opens "#/tickets?view=available" or "#/tickets?key=MDP-1": show that tab (or the one holding the
// row, once the board has loaded) and scroll to the row. The query goes, so the same notice works again.
export function useBoardTarget(
  rows: readonly BoardRow[] | undefined,
  show: (view: BoardViewId) => void,
): void {
  const [wanted, setWanted] = useState<BoardTarget | null>(null)

  useEffect(() => {
    function readHash(): void {
      const target = boardTargetFromHash(currentHash())
      if (target !== null) {
        replaceHash(currentHash().split('?')[0] ?? '')
        setWanted(target)
      }
    }
    readHash()
    window.addEventListener('hashchange', readHash)
    return () => {
      window.removeEventListener('hashchange', readHash)
    }
  }, [])

  useEffect(() => {
    if (wanted === null) {
      return
    }
    if (wanted.view !== null) {
      show(wanted.view)
      setWanted(null)
      return
    }
    if (rows === undefined) {
      return // the board is still loading
    }
    const row = rows.find((candidate) => candidate.ticket.key === wanted.key)
    if (row !== undefined) {
      show(viewOfRow(row))
      scrollToTicket(row.ticket.key)
    }
    setWanted(null)
  }, [wanted, rows, show])
}

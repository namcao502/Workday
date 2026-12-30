import type { BoardRow } from '@workmate/core'
import { formatDateOnly, t, type Language } from '../i18n.js'
import { Tip } from '../ui/Tip.js'
import { dueUrgencyOf, etaUrgencyOf } from './boardView.js'
import { DueDate } from './DueDate.js'

interface RowDateProps {
  readonly row: BoardRow
  readonly language: Language
}

// A ticket's one date: the due date, else the ETA, named as such. The tooltip has both when there are two.
export function RowDate({ row, language }: RowDateProps): React.JSX.Element | null {
  const { dueDate, eta } = row.ticket
  const etaText = eta === null ? null : `${t('board.eta')} ${formatDateOnly(eta, language)}`
  if (dueDate === null) {
    return etaText === null ? null : <DueDate urgency={etaUrgencyOf(row)} text={etaText} />
  }
  const due = formatDateOnly(dueDate, language)
  const dueText = <DueDate urgency={dueUrgencyOf(row)} text={due} />
  return etaText === null ? (
    dueText
  ) : (
    <Tip content={`${t('board.due')} ${due}\n${etaText}`}>{dueText}</Tip>
  )
}

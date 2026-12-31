import type { BoardRow } from '@workmate/core'
import { t } from '../i18n.js'

// "part of MDP-100" on a sub-task: opens the parent in Jira, as its own key does. Nothing on any other ticket.
export function ParentLink({ row }: { readonly row: BoardRow }): React.JSX.Element | null {
  const { key, parentKey } = row.ticket
  if (parentKey === null) {
    return null
  }
  const text = t('board.partOf', { parentKey })
  const className = 'shrink-0 whitespace-nowrap text-xs text-muted'
  if (!row.url.endsWith(key)) {
    return <span className={className}>{text}</span>
  }
  return (
    <a
      className={`${className} no-underline hover:text-accent hover:underline`}
      href={`${row.url.slice(0, -key.length)}${parentKey}`}
      target="_blank"
      rel="noopener noreferrer"
    >
      {text}
    </a>
  )
}

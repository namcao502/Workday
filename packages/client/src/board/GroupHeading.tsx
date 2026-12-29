import { t } from '../i18n.js'
import type { RowGroup, RowGroupId } from './boardView.js'
import { StatusText } from './StatusText.js'

function groupLabel(id: RowGroupId): string {
  switch (id) {
    case 'you':
      return t('board.groupYou')
    case 'notStarted':
      return t('board.groupNotStarted')
    case 'reviewer':
      return t('board.groupReviewer')
    case 'deploy':
      return t('board.stageDev')
    case 'qc':
      return t('board.groupQc')
    case 'finished':
      return t('board.stageDone')
  }
}

// "Waiting for a review (11)  PR & Code Review": who holds these tickets, and the Jira status they share.
export function GroupHeading({ group }: { readonly group: RowGroup }): React.JSX.Element {
  const isMine = group.id === 'you'
  return (
    <span className="flex items-baseline gap-2">
      <span className={`text-sm font-semibold ${isMine ? 'text-warning' : ''}`}>
        {`${groupLabel(group.id)} (${String(group.rows.length)})`}
      </span>
      {group.status?.status == null ? null : (
        <span className="text-xs font-normal">
          <StatusText status={group.status.status} statusCategory={group.status.statusCategory} />
        </span>
      )}
    </span>
  )
}

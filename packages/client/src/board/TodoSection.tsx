import { t } from '../i18n.js'

// To do above every board view: its items whenever there is one, one line when there is none.
export function TodoSection({
  count,
  children,
}: {
  readonly count: number
  readonly children: React.ReactNode
}): React.JSX.Element {
  const title = t('board.toDo', { count: String(count) })
  return (
    <section
      aria-label={title}
      className="flex max-h-[40vh] min-h-0 flex-none flex-col rounded-2xl bg-surface-secondary px-3 py-1.5"
      data-testid="board-todo"
    >
      <p className="m-0 flex items-center gap-2 py-0.5 text-sm">
        <span className="font-semibold">{title}</span>
        {count === 0 ? <span className="text-muted">{t('board.nothingToDo')}</span> : null}
      </p>
      {count === 0 ? null : <div className="min-h-0 overflow-y-auto pt-1 pb-1.5">{children}</div>}
    </section>
  )
}

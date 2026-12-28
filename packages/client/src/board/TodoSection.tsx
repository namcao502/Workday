import { Button } from '@heroui/react'
import { useState } from 'react'
import { t } from '../i18n.js'
import { useNarrow } from '../shell/useNarrow.js'

const CUT_FROM = 2

// To do above every board view: its items whenever there is one, one line when there is none.
export function TodoSection({
  count,
  children,
}: {
  readonly count: number
  readonly children: React.ReactNode
}): React.JSX.Element {
  // A box that scrolls inside a scrolling page is a trap on a phone: there a long list is cut, with a way to see all.
  const phone = useNarrow()
  const [all, setAll] = useState(false)
  const cuttable = phone && count > CUT_FROM
  const cut = cuttable && !all
  const title = t('board.toDo', { count: String(count) })
  return (
    <section
      aria-label={title}
      className="flex min-h-0 flex-none flex-col min-[720px]:max-h-[40vh] rounded-2xl bg-surface-secondary px-3 py-1.5"
      data-testid="board-todo"
    >
      <p className="m-0 flex items-center gap-2 py-0.5 text-sm">
        <span className="font-semibold">{title}</span>
        {count === 0 ? <span className="text-muted">{t('board.nothingToDo')}</span> : null}
      </p>
      {count === 0 ? null : (
        <div
          className={`min-h-0 pt-1 pb-1.5 ${cut ? 'max-h-[40vh] overflow-hidden' : 'overflow-y-auto'}`}
        >
          {children}
        </div>
      )}
      {cuttable ? (
        <Button
          variant="ghost"
          size="sm"
          fullWidth
          aria-expanded={all}
          onPress={() => {
            setAll(!all)
          }}
        >
          {all ? t('board.showLess') : t('board.showAllToDo', { count: String(count) })}
        </Button>
      ) : null}
    </section>
  )
}

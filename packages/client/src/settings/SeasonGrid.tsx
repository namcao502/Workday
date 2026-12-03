import { SEASONS, type Season } from '@workday/core'
import { t } from '../i18n.js'
import { seasonName } from '../season/seasonName.js'
import { SCENE_HEIGHT, SCENE_WIDTH, seasonScene } from '../season/seasonScenes.js'

const COLUMNS = 4

interface SeasonGridProps {
  readonly value: Season | null // null while the season follows the date, a shuffle or is off
  readonly onChange: (season: Season) => void
}

// The seasons as a 4 x 2 grid of their sidebar pictures, so none hides behind a sideways scroll. Arrow keys
// walk it like the picture reads: Left and Right along a row, Up and Down between the rows.
export function SeasonGrid({ value, onChange }: SeasonGridProps): React.JSX.Element {
  const focusable = value ?? SEASONS[0]

  function move(from: number, step: number): void {
    const next = SEASONS[(from + step + SEASONS.length) % SEASONS.length]
    if (next !== undefined) {
      onChange(next)
    }
  }

  return (
    <div
      role="radiogroup"
      aria-label={t('settings.seasons')}
      className="grid w-full max-w-[24rem] grid-cols-4 gap-2"
    >
      {SEASONS.map((season, index) => {
        const selected = season === value
        return (
          <button
            key={season}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={season === focusable ? 0 : -1}
            className={`flex min-w-0 flex-col items-center gap-1 rounded-xl p-1.5 text-center text-xs leading-tight ${
              selected
                ? 'segment-on bg-surface shadow-surface ring-2 ring-accent'
                : 'text-muted hover:bg-surface hover:text-foreground'
            }`}
            onClick={() => {
              onChange(season)
            }}
            onKeyDown={(event) => {
              const steps: Record<string, number> = {
                ArrowRight: 1,
                ArrowLeft: -1,
                ArrowDown: COLUMNS,
                ArrowUp: -COLUMNS,
              }
              const step = steps[event.key]
              if (step !== undefined) {
                event.preventDefault()
                move(index, step)
              }
            }}
          >
            <svg
              aria-hidden="true"
              xmlns="http://www.w3.org/2000/svg"
              viewBox={`0 0 ${String(SCENE_WIDTH)} ${String(SCENE_HEIGHT)}`}
              // Up to its full size, smaller in a narrow card.
              className="h-auto w-full max-w-[72px]"
              // Built from constant motifs in season/, never from user input.
              dangerouslySetInnerHTML={{ __html: seasonScene(season) }}
            />
            {seasonName(season)}
          </button>
        )
      })}
    </div>
  )
}

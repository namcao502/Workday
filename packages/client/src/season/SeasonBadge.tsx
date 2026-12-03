import type { Season } from '@workday/core'
import { festivalCountdown } from './festivalCountdown.js'
import { requestSeasonBurst } from './seasonBurst.js'
import { Tip } from '../ui/Tip.js'
import { seasonName } from './seasonName.js'
import { SCENE_HEIGHT, SCENE_WIDTH, seasonScene, seasonStrip, STRIP_WIDTH } from './seasonScenes.js'

interface SeasonBadgeProps {
  readonly season: Season | null
  readonly collapsed: boolean
  readonly moving: boolean // the motifs sway; only at the full effect level
  readonly today?: string | null // for the countdown in the hover title
}

// The season's picture above Settings: a wide scene, or a narrow strip on the icon rail. Decoration only, so it
// is hidden from screen readers; the hover title names the season and counts down to the next festival, and a
// click sends a short flurry of the season's particles over the app.
export function SeasonBadge({
  season,
  collapsed,
  moving,
  today = null,
}: SeasonBadgeProps): React.JSX.Element | null {
  if (season === null) {
    return null
  }
  const width = collapsed ? STRIP_WIDTH : SCENE_WIDTH
  // The markup is built from constant motifs in this folder, never from user input.
  const markup = collapsed ? seasonStrip(season) : seasonScene(season)
  const countdown = today === null ? null : festivalCountdown(today)
  const hint = countdown === null ? seasonName(season) : `${seasonName(season)}\n${countdown}`
  return (
    // The app's tooltip, beside the sidebar rather than over the page.
    <Tip content={hint} placement="right" className="block">
      <div
        data-testid="season-badge"
        data-variant={collapsed ? 'strip' : 'wide'}
        aria-hidden="true"
        onClick={requestSeasonBurst}
        className={`season-badge season-fade-in mb-2 flex cursor-pointer justify-center${moving ? ' season-badge--moving' : ''}`}
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox={`0 0 ${String(width)} ${String(SCENE_HEIGHT)}`}
          width={width}
          height={SCENE_HEIGHT}
          dangerouslySetInnerHTML={{ __html: markup }}
        />
      </div>
    </Tip>
  )
}

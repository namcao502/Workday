import type { Season } from '@workday/core'
import { seasonName } from './seasonName.js'
import { SCENE_HEIGHT, SCENE_WIDTH, seasonScene, seasonStrip, STRIP_WIDTH } from './seasonScenes.js'

interface SeasonBadgeProps {
  readonly season: Season | null
  readonly collapsed: boolean
  readonly moving: boolean // the motifs sway; only at the full effect level
}

// The season's picture above Settings: a wide scene, or a narrow strip on the icon rail. Decoration only, so it
// is hidden from screen readers; the hover title names the season.
export function SeasonBadge({
  season,
  collapsed,
  moving,
}: SeasonBadgeProps): React.JSX.Element | null {
  if (season === null) {
    return null
  }
  const width = collapsed ? STRIP_WIDTH : SCENE_WIDTH
  // The markup is built from constant motifs in this folder, never from user input.
  const markup = collapsed ? seasonStrip(season) : seasonScene(season)
  return (
    <div
      data-testid="season-badge"
      data-variant={collapsed ? 'strip' : 'wide'}
      title={seasonName(season)}
      aria-hidden="true"
      className={`season-badge season-fade-in mb-2 flex justify-center${moving ? ' season-badge--moving' : ''}`}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox={`0 0 ${String(width)} ${String(SCENE_HEIGHT)}`}
        width={width}
        height={SCENE_HEIGHT}
        dangerouslySetInnerHTML={{ __html: markup }}
      />
    </div>
  )
}

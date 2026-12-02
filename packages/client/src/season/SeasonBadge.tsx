import type { Season } from '@workday/core'
import { seasonName } from './seasonName.js'
import { SCENE_HEIGHT, SCENE_WIDTH, seasonScene, seasonTile, TILE_SIZE } from './seasonScenes.js'

interface SeasonBadgeProps {
  readonly season: Season | null
  readonly collapsed: boolean
  readonly moving: boolean // the motifs sway; only at the full effect level
}

// The season's picture above Settings: a wide scene, or a small tile on the icon rail. Decoration only, so it
// is hidden from screen readers; the hover title names the season.
export function SeasonBadge({
  season,
  collapsed,
  moving,
}: SeasonBadgeProps): React.JSX.Element | null {
  if (season === null) {
    return null
  }
  const [width, height] = collapsed ? [TILE_SIZE, TILE_SIZE] : [SCENE_WIDTH, SCENE_HEIGHT]
  // The markup is built from constant motifs in this folder, never from user input.
  const markup = collapsed ? seasonTile(season) : seasonScene(season)
  return (
    <div
      data-testid="season-badge"
      data-variant={collapsed ? 'tile' : 'wide'}
      title={seasonName(season)}
      aria-hidden="true"
      className={`season-badge season-fade-in mb-2 flex justify-center${moving ? ' season-badge--moving' : ''}`}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox={`0 0 ${String(width)} ${String(height)}`}
        width={width}
        height={height}
        dangerouslySetInnerHTML={{ __html: markup }}
      />
    </div>
  )
}

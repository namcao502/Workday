import type { Season } from '@workday/core'
import { useSettings } from '../api/useSettings.js'
import { useNarrow } from '../shell/useNarrow.js'
import { effectLevel } from './effectLevel.js'
import type { EffectLevel } from './SeasonLayer.js'
import { useActiveSeason } from './useActiveSeason.js'

export interface SeasonShown {
  readonly season: Season | null
  readonly level: EffectLevel
}

// The season on screen now and how much of it is drawn; read by the app root and the sidebar.
export function useSeasonShown(): SeasonShown {
  const config = useSettings().data?.config
  const season = useActiveSeason(config?.season, config?.timeZone)
  const level = effectLevel(config?.seasonEffects, useNarrow())
  return { season, level }
}

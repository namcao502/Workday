import { todayIn, type Season } from '@workday/core'
import { useSettings } from '../api/useSettings.js'
import { useNarrow } from '../shell/useNarrow.js'
import { effectLevel } from './effectLevel.js'
import type { EffectLevel } from './SeasonLayer.js'
import { useActiveSeason } from './useActiveSeason.js'
import { usePageActive } from './usePageActive.js'

export interface SeasonShown {
  readonly season: Season | null
  readonly level: EffectLevel
  readonly today: string // in the configured time zone, for the festival countdown
  readonly active: boolean // someone is looking: animations run only then
}

// The season on screen now and how much of it is drawn; read by the app root and the sidebar.
export function useSeasonShown(): SeasonShown {
  const config = useSettings().data?.config
  const season = useActiveSeason(config?.season, config?.timeZone)
  const level = effectLevel(config?.seasonEffects, useNarrow())
  // useActiveSeason re-renders on the hour, so this turns over at midnight too.
  const today = todayIn(config?.timeZone ?? 'UTC', new Date())
  return { season, level, today, active: usePageActive() }
}

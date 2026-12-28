import { useCallback, useSyncExternalStore } from 'react'

const NARROW_QUERY = '(max-width: 719px)'
// A tablet or a half-screen window: the sidebar starts as icons, the Workspace shows one pane at a time.
const COMPACT_QUERY = '(max-width: 1023px)'
// A laptop or a window short of full HD: the sidebar starts as icons, so the pages keep the width.
const MEDIUM_QUERY = '(max-width: 1279px)'

// An environment without matchMedia (a test DOM) is never narrow.
function mediaList(query: string): MediaQueryList | null {
  return typeof window.matchMedia === 'function' ? window.matchMedia(query) : null
}

function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const media = mediaList(query)
      media?.addEventListener('change', onChange)
      return () => {
        media?.removeEventListener('change', onChange)
      }
    },
    [query],
  )
  return useSyncExternalStore(subscribe, () => mediaList(query)?.matches ?? false)
}

// A finger on glass, whose keyboard has no Shift+Enter: there Enter adds a line and only the button sends.
const TOUCH_QUERY = '(pointer: coarse)'

export function useTouch(): boolean {
  return useMedia(TOUCH_QUERY)
}

export function useNarrow(): boolean {
  return useMedia(NARROW_QUERY)
}

export function useCompact(): boolean {
  return useMedia(COMPACT_QUERY)
}

export function useMedium(): boolean {
  return useMedia(MEDIUM_QUERY)
}

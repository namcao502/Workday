// A scratch server (screenshots, a quick check) sets WORKMATE_EXIT_AFTER_IDLE_MINUTES so it ends by itself when
// the command that started it is cut off before its kill. The app and npm run dev leave it unset.
export const IDLE_EXIT_VARIABLE = 'WORKMATE_EXIT_AFTER_IDLE_MINUTES'

const MILLISECONDS_PER_MINUTE = 60_000
const CHECK_EVERY_MS = 30_000

export function parseIdleExitMinutes(value: string | undefined): number | null {
  if (value === undefined || !/^\d+$/.test(value)) {
    return null
  }
  const minutes = Number(value)
  return minutes > 0 ? minutes : null
}

// Calls onIdle once when no touch came for the given minutes; returns the touch to call on every request.
export function watchIdle(minutes: number, onIdle: () => void): () => void {
  const limitMs = minutes * MILLISECONDS_PER_MINUTE
  let lastSeen = Date.now()
  const timer = setInterval(() => {
    if (Date.now() - lastSeen >= limitMs) {
      clearInterval(timer)
      onIdle()
    }
  }, CHECK_EVERY_MS)
  // The check alone must not keep the process alive.
  timer.unref()
  return () => {
    lastSeen = Date.now()
  }
}

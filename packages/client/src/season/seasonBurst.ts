// The sidebar's picture asks the particle layer at the app root for a short flurry; the two sit in
// different trees, so a window event carries the request.
const BURST_EVENT = 'workday:season-burst'

export function requestSeasonBurst(): void {
  window.dispatchEvent(new Event(BURST_EVENT))
}

export function onSeasonBurst(listener: () => void): () => void {
  window.addEventListener(BURST_EVENT, listener)
  return () => {
    window.removeEventListener(BURST_EVENT, listener)
  }
}

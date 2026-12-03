// Drawing pieces the seasonal scenes share. Every value is a constant of this file, never user input.

function n(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1)
}

export const BRANCH_STROKE = "stroke='#7a5242' stroke-width='2' fill='none' stroke-linecap='round'"

export function branch(d: string): string {
  return `<path d='${d}' ${BRANCH_STROKE}/>`
}

export function envelope(x: number, y: number, angle: number, scale = 1): string {
  return (
    `<g transform='translate(${n(x)} ${n(y)}) rotate(${n(angle)}) scale(${n(scale)})'>` +
    "<rect x='-5' y='-6.5' width='10' height='13' rx='1.2' fill='#d42f2a'/>" +
    "<path d='M-5 -3.6 Q0 0.4 5 -3.6' stroke='#f5c542' stroke-width='.8' fill='none'/>" +
    "<circle cy='1.8' r='2' fill='#f5c542'/></g>"
  )
}

// A string from the top edge down to where a lantern hangs.
export function hangingString(x: number, y: number): string {
  return `<line x1='${n(x)}' y1='0' x2='${n(x)}' y2='${n(y)}' stroke='#f5c542' stroke-width='.8'/>`
}

const CLOUD_PATH =
  'M-14 6 Q-20 6 -19.6 1 Q-19 -4 -13 -3.4 Q-11 -10 -3 -9 Q3 -13 9 -8 Q16 -9 17 -2 Q22 -1 21 3 Q20 6 15 6Z'

export function cloud(x: number, y: number, scale = 1): string {
  return (
    `<g transform='translate(${n(x)} ${n(y)}) scale(${n(scale)})'>` +
    `<path d='${CLOUD_PATH}' fill='#cfd9e4' stroke='#a7b6c6' stroke-width='.8'/></g>`
  )
}

export function moon(x: number, y: number, r: number): string {
  return (
    `<circle cx='${n(x)}' cy='${n(y)}' r='${n(r)}' fill='#fde68a'/>` +
    `<circle cx='${n(x - r * 0.3)}' cy='${n(y - r * 0.25)}' r='${n(r * 0.18)}' fill='#fcd34d'/>` +
    `<circle cx='${n(x + r * 0.35)}' cy='${n(y + r * 0.3)}' r='${n(r * 0.13)}' fill='#fcd34d'/>`
  )
}

export function snowman(x: number, y: number, scale = 1): string {
  const body = "fill='#ffffff' stroke='#bae6fd' stroke-width='.8'"
  return (
    `<g transform='translate(${n(x)} ${n(y)}) scale(${n(scale)})'>` +
    `<circle r='9' ${body}/><circle cy='-14' r='6' ${body}/>` +
    "<circle cx='-2' cy='-15.5' r='.9' fill='#334155'/><circle cx='2' cy='-15.5' r='.9' fill='#334155'/>" +
    "<path d='M0 -13.5 l4 1 l-4 .8z' fill='#f97316'/>" +
    "<path d='M-5 -9 q5 2 10 0' stroke='#dc2626' stroke-width='2' fill='none' stroke-linecap='round'/></g>"
  )
}

export function sailboat(x: number, y: number): string {
  return (
    `<g transform='translate(${n(x)} ${n(y)})'>` +
    "<path d='M-12 0 h24 l-4 6 h-16z' fill='#92400e'/>" +
    "<path d='M0 -2 V-26 L13 -3Z' fill='#ffffff' stroke='#94a3b8' stroke-width='.8'/></g>"
  )
}

export function birds(points: readonly (readonly [number, number])[]): string {
  const d = points.map(([x, y]) => `M${n(x)} ${n(y)} q4 -4 8 0 q4 -4 8 0`).join(' ')
  return `<path d='${d}' stroke='#64748b' stroke-width='1.2' fill='none' stroke-linecap='round'/>`
}

// Strings of lights sagging between hooks; each bulb sits on the curve itself, so the colors follow the string.
const BULB_COLORS = ['#ef4444', '#facc15', '#3b82f6', '#22c55e'] as const

export function garland(width: number, spans: number, top: number, low: number): string {
  const span = width / spans
  const sag = (t: number): number => (1 - t) ** 2 * top + 2 * t * (1 - t) * low + t ** 2 * top
  const curve = Array.from(
    { length: spans },
    (_, index) => `Q${n(span * index + span / 2)} ${n(low)} ${n(span * (index + 1))} ${n(top)}`,
  ).join(' ')
  const bulbs = Array.from({ length: spans }, (_, index) =>
    [0.2, 0.4, 0.6, 0.8].map((t) => [span * index + span * t, sag(t)] as const),
  )
    .flat()
    .map(
      ([x, y], index) =>
        `<circle class='season-bulb' style='animation-delay:-${n((index % 3) * 0.5)}s' cx='${n(x)}' cy='${n(y + 2.4)}' r='2.6' fill='${BULB_COLORS[index % BULB_COLORS.length] ?? ''}'/>`,
    )
    .join('')
  return `<path d='M0 ${n(top)} ${curve}' stroke='#166534' stroke-width='1.6' fill='none'/>${bulbs}`
}

// A candy cane: a dark rim, a white body and red stripes dashed over it, hook to the left. The stripes have flat
// ends: round caps would stretch each dash over the white gap and leave the cane all red.
const CANE_PATH = "d='M1.6 6 V-2.4 A2.6 2.6 0 0 0 -3.6 -2.4 V-1'"
export const CANDY_CANE =
  `<g data-motif='candy-cane' fill='none' stroke-linecap='round'>` +
  `<path ${CANE_PATH} stroke='#9f1239' stroke-width='3.4'/>` +
  `<path ${CANE_PATH} stroke='#ffffff' stroke-width='2.4'/>` +
  `<path ${CANE_PATH} stroke='#dc2626' stroke-width='2.4' stroke-dasharray='1.4 1.4' stroke-linecap='butt'/></g>`

// A filled band from a wavy top edge down to the bottom of the picture.
export function ground(d: string, fill: string, opacity: number, stroke = ''): string {
  return `<path d='${d}' fill='${fill}' fill-opacity='${n(opacity)}'${stroke === '' ? '' : ` stroke='${stroke}' stroke-width='.8'`}/>`
}

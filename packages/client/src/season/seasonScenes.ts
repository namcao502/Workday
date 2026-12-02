import type { Season } from '@workday/core'
import { seasonMotif } from './motifs.js'

// The sidebar's seasonal picture: a wide scene above Settings, or a small tile when the sidebar is an icon rail.
// Drawn from the same motifs as the cursors; the tint is see-through so it sits on light and dark alike.

export const SCENE_WIDTH = 184
export const SCENE_HEIGHT = 64
export const TILE_SIZE = 40

// x, y, scale, rotation in degrees. A motif spans about 12 units at scale 1.
type Placement = readonly [number, number, number, number?]

interface Scene {
  readonly tint: string
  readonly back: string // drawn under the motifs: hills, branches, the moon
  readonly motifs: readonly Placement[]
  readonly front?: string // drawn over the motifs
  readonly motif?: string // replaces the cursor motif where that one reads poorly this small
}

const BRANCH_STROKE = "stroke='#7a5242' stroke-width='2' fill='none' stroke-linecap='round'"

function envelope(x: number, y: number, angle: number): string {
  return (
    `<g transform='translate(${String(x)} ${String(y)}) rotate(${String(angle)})'>` +
    "<rect x='-5' y='-6.5' width='10' height='13' rx='1.2' fill='#d42f2a'/>" +
    "<path d='M-5 -3.6 Q0 0.4 5 -3.6' stroke='#f5c542' stroke-width='.8' fill='none'/>" +
    "<circle cy='1.8' r='2' fill='#f5c542'/></g>"
  )
}

function lanternString(x: number, y: number): string {
  return `<line x1='${String(x)}' y1='0' x2='${String(x)}' y2='${String(y)}' stroke='#f5c542' stroke-width='.8'/>`
}

const CLOUD =
  "<path d='M-14 6 Q-20 6 -19.6 1 Q-19 -4 -13 -3.4 Q-11 -10 -3 -9 Q3 -13 9 -8 Q16 -9 17 -2 Q22 -1 21 3 Q20 6 15 6Z' " +
  "fill='#cfd9e4' stroke='#a7b6c6' stroke-width='.8'/>"

// Two sagging strings of lights; each bulb hangs on the curve itself (x runs linearly, the control point is
// centered), so the colors follow the string.
const SAG_TOP = 6
const SAG_LOW = 30
const BULB_COLORS = ['#ef4444', '#facc15', '#3b82f6', '#22c55e'] as const

function sagY(t: number): number {
  return (1 - t) ** 2 * SAG_TOP + 2 * t * (1 - t) * SAG_LOW + t ** 2 * SAG_TOP
}

const GARLAND =
  `<path d='M0 ${String(SAG_TOP)} Q46 ${String(SAG_LOW)} 92 ${String(SAG_TOP)} Q138 ${String(SAG_LOW)} 184 ${String(SAG_TOP)}' ` +
  "stroke='#166534' stroke-width='1.6' fill='none'/>" +
  [0, 92]
    .flatMap((start) => [0.2, 0.4, 0.6, 0.8].map((t) => [start + 92 * t, sagY(t)] as const))
    .map(
      ([x, y], index) =>
        `<circle cx='${x.toFixed(1)}' cy='${(y + 2.4).toFixed(1)}' r='2.6' fill='${BULB_COLORS[index % BULB_COLORS.length] ?? ''}'/>`,
    )
    .join('')

// A candy cane: a dark rim, a white body and red stripes dashed over it, hook to the left. The stripes have flat
// ends: round caps would stretch each dash over the white gap and leave the cane all red.
const CANE_PATH = "d='M1.6 6 V-2.4 A2.6 2.6 0 0 0 -3.6 -2.4 V-1'"
const CANDY_CANE =
  `<g data-motif='candy-cane' fill='none' stroke-linecap='round'>` +
  `<path ${CANE_PATH} stroke='#9f1239' stroke-width='3.4'/>` +
  `<path ${CANE_PATH} stroke='#ffffff' stroke-width='2.4'/>` +
  `<path ${CANE_PATH} stroke='#dc2626' stroke-width='2.4' stroke-dasharray='1.4 1.4' stroke-linecap='butt'/></g>`

const SCENES: Record<Season, Scene> = {
  spring: {
    tint: '#f472b6',
    back: `<path d='M-4 52 Q46 30 96 38 T190 20' ${BRANCH_STROKE}/>`,
    motifs: [
      [28, 42, 1.3, 10],
      [62, 34, 1.05, -15],
      [98, 37, 1.4, 20],
      [134, 29, 1, 0],
      [166, 22, 1.25, -20],
      [80, 54, 0.5, 30],
      [150, 48, 0.45, -40],
    ],
  },
  summer: {
    tint: '#38bdf8',
    back: "<path d='M108 16 q4 -4 8 0 q4 -4 8 0 M134 24 q3 -3 6 0 q3 -3 6 0' stroke='#64748b' stroke-width='1.2' fill='none' stroke-linecap='round'/>",
    motifs: [[34, 24, 2.1]],
    front:
      "<path d='M0 50 Q23 43 46 50 T92 50 T138 50 T184 50 V64 H0Z' fill='#38bdf8' fill-opacity='.45'/>" +
      "<path d='M0 56 Q23 50 46 56 T92 56 T138 56 T184 56 V64 H0Z' fill='#0ea5e9' fill-opacity='.55'/>",
  },
  autumn: {
    tint: '#f97316',
    back: "<path d='M0 54 Q60 42 120 52 T184 48 V64 H0Z' fill='#c2410c' fill-opacity='.25'/>",
    motifs: [
      [24, 18, 1.2, 20],
      [68, 30, 1, -30],
      [110, 14, 1.3, 45],
      [150, 30, 1.1, -10],
      [172, 12, 0.85, 60],
      [56, 55, 0.8, 80],
      [138, 56, 0.9, -60],
    ],
  },
  winter: {
    tint: '#0ea5e9',
    back: '',
    motifs: [
      [20, 18, 1],
      [56, 30, 0.8],
      [92, 14, 1.2],
      [128, 28, 0.9],
      [166, 16, 1.1],
    ],
    front:
      "<path d='M0 52 Q46 38 92 48 T184 44 V64 H0Z' fill='#ffffff' fill-opacity='.92' stroke='#bae6fd' stroke-width='.8'/>",
  },
  christmas: {
    tint: '#16a34a',
    back: GARLAND,
    motif: CANDY_CANE,
    motifs: [
      [32, 45, 1.4, -14],
      [92, 44, 1.5, 10],
      [152, 45, 1.4, -14],
    ],
  },
  tet: {
    tint: '#ef4444',
    back: `<path d='M-4 18 Q56 36 108 24 T190 32' ${BRANCH_STROKE}/>`,
    motifs: [
      [26, 25, 1.3, 15],
      [60, 30, 1.1, -10],
      [94, 26, 1.4, 25],
      [130, 25, 1, 0],
      [166, 30, 1.2, -20],
    ],
    front: envelope(44, 50, -12) + envelope(148, 50, 10),
  },
  midautumn: {
    tint: '#6366f1',
    back:
      "<circle cx='150' cy='26' r='15' fill='#fde68a'/>" +
      "<circle cx='145' cy='22' r='2.6' fill='#fcd34d'/><circle cx='155' cy='31' r='2' fill='#fcd34d'/>" +
      lanternString(36, 20) +
      lanternString(78, 30) +
      lanternString(112, 16),
    motifs: [
      [36, 28, 1.5],
      [78, 38, 1.25],
      [112, 24, 1],
    ],
  },
  rain: {
    tint: '#64748b',
    back:
      `<g transform='translate(44 16)'>${CLOUD}</g><g transform='translate(130 13) scale(.85)'>${CLOUD}</g>` +
      "<ellipse cx='92' cy='58' rx='40' ry='3.4' fill='#60a5fa' fill-opacity='.35'/>",
    motifs: [
      [32, 36, 0.8],
      [56, 44, 0.75],
      [118, 34, 0.8],
      [142, 44, 0.75],
      [88, 40, 0.7],
    ],
  },
}

function tintRect(width: number, height: number, tint: string): string {
  return `<rect width='${String(width)}' height='${String(height)}' rx='12' fill='${tint}' fill-opacity='.14'/>`
}

// The outer group places the motif; the inner one is what the CSS sways, so the two transforms do not clash.
function placed(season: Season, [x, y, scale, angle = 0]: Placement, index: number): string {
  return (
    `<g transform='translate(${String(x)} ${String(y)}) rotate(${String(angle)}) scale(${String(scale)})'>` +
    `<g class='season-motif' style='animation-delay:-${String(index * 0.7)}s'>${SCENES[season].motif ?? seasonMotif(season)}</g></g>`
  )
}

export function seasonScene(season: Season): string {
  const scene = SCENES[season]
  return (
    tintRect(SCENE_WIDTH, SCENE_HEIGHT, scene.tint) +
    scene.back +
    scene.motifs.map((placement, index) => placed(season, placement, index)).join('') +
    (scene.front ?? '')
  )
}

export function seasonTile(season: Season): string {
  const center = TILE_SIZE / 2
  return (
    tintRect(TILE_SIZE, TILE_SIZE, SCENES[season].tint) + placed(season, [center, center, 2.3], 0)
  )
}

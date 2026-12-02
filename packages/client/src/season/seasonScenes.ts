import type { Season } from '@workday/core'
import { seasonMotif } from './motifs.js'
import {
  birds,
  branch,
  CANDY_CANE,
  cloud,
  envelope,
  garland,
  ground,
  hangingString,
  moon,
  sailboat,
  snowman,
} from './sceneParts.js'

// The sidebar's seasonal picture above Settings, about four nav buttons high: a wide scene on the open sidebar,
// a narrow strip on the icon rail. The tint is see-through so it sits on light and dark alike.

export const SCENE_WIDTH = 184
export const STRIP_WIDTH = 40
export const SCENE_HEIGHT = 180

// x, y, scale, rotation in degrees. A motif spans about 12 units at scale 1.
type Placement = readonly [number, number, number, number?]

interface Layout {
  readonly back: string // drawn under the motifs: hills, branches, the moon
  readonly motifs: readonly Placement[]
  readonly front?: string // drawn over the motifs
}

interface Scene {
  readonly tint: string
  readonly motif?: string // replaces the cursor motif where that one reads poorly this small
  readonly wide: Layout
  readonly strip: Layout
}

const H = SCENE_HEIGHT

const SCENES: Record<Season, Scene> = {
  spring: {
    tint: '#f472b6',
    wide: {
      back: branch('M-4 70 Q50 30 100 52 T190 26') + branch('M-4 128 Q60 104 118 120 T190 104'),
      motifs: [
        [24, 56, 1.4, 10],
        [58, 42, 1.1, -15],
        [98, 50, 1.5, 20],
        [136, 40, 1.1, 0],
        [168, 30, 1.3, -20],
        [28, 120, 1.2, 0],
        [78, 112, 1.3, 15],
        [130, 118, 1.1, -10],
        [168, 108, 1.2, 0],
        [60, 84, 0.5, 30],
        [118, 86, 0.45, 0],
        [40, 158, 0.45, -30],
        [96, 162, 0.5, 20],
        [150, 152, 0.5, 0],
      ],
    },
    strip: {
      back: branch('M30 -4 Q8 50 24 96 T16 184'),
      motifs: [
        [22, 26, 1.3, 10],
        [15, 62, 1.1, -15],
        [24, 98, 1.3, 20],
        [17, 136, 1.1, 0],
        [24, 166, 0.9, -10],
      ],
    },
  },
  summer: {
    tint: '#38bdf8',
    wide: {
      back: birds([
        [104, 40],
        [128, 54],
        [150, 34],
      ]),
      motifs: [[42, 46, 2.8]],
      front:
        sailboat(130, 128) +
        ground('M0 132 Q23 125 46 132 T92 132 T138 132 T184 132 V180 H0Z', '#38bdf8', 0.45) +
        ground('M0 148 Q23 141 46 148 T92 148 T138 148 T184 148 V180 H0Z', '#0ea5e9', 0.55),
    },
    strip: {
      back: birds([
        [12, 72],
        [18, 90],
      ]),
      motifs: [[20, 32, 2]],
      front:
        ground('M0 138 Q10 132 20 138 T40 138 V180 H0Z', '#38bdf8', 0.45) +
        ground('M0 152 Q10 146 20 152 T40 152 V180 H0Z', '#0ea5e9', 0.55),
    },
  },
  autumn: {
    tint: '#f97316',
    wide: {
      back: ground('M0 150 Q60 132 120 146 T184 140 V180 H0Z', '#c2410c', 0.25),
      motifs: [
        [24, 22, 1.2, 20],
        [70, 40, 1, -30],
        [112, 18, 1.3, 45],
        [152, 44, 1.1, -10],
        [172, 14, 0.85, 60],
        [40, 78, 1, 30],
        [96, 88, 1.2, -20],
        [146, 96, 0.9, 40],
        [60, 124, 0.8, -50],
        [120, 122, 1, 15],
        [30, 162, 0.8, 80],
        [150, 164, 0.9, -60],
      ],
    },
    strip: {
      back: ground('M0 160 Q20 150 40 158 V180 H0Z', '#c2410c', 0.25),
      motifs: [
        [14, 22, 1.1, 20],
        [26, 54, 1, -30],
        [13, 86, 1.2, 45],
        [26, 116, 1, -10],
        [16, 146, 0.9, 60],
      ],
    },
  },
  winter: {
    tint: '#0ea5e9',
    wide: {
      back: '',
      motifs: [
        [22, 22, 1],
        [64, 40, 0.8],
        [104, 18, 1.2],
        [144, 38, 0.9],
        [170, 74, 1],
        [30, 82, 0.9],
        [84, 94, 1.1],
        [128, 106, 0.8],
        [52, 126, 0.7],
      ],
      front:
        ground('M0 146 Q46 126 92 140 T184 132 V180 H0Z', '#ffffff', 0.92, '#bae6fd') +
        snowman(144, 150),
    },
    strip: {
      back: '',
      motifs: [
        [14, 22, 1],
        [27, 50, 0.8],
        [14, 80, 1.1],
        [26, 108, 0.9],
      ],
      front:
        ground('M0 156 Q20 146 40 154 V180 H0Z', '#ffffff', 0.92, '#bae6fd') +
        snowman(20, 158, 0.8),
    },
  },
  christmas: {
    tint: '#16a34a',
    motif: CANDY_CANE,
    wide: {
      back: garland(SCENE_WIDTH, 2, 6, 30) + garland(SCENE_WIDTH, 3, 58, 76),
      motifs: [
        [32, 116, 1.7, -14],
        [92, 108, 1.9, 10],
        [152, 116, 1.7, -14],
      ],
      front: ground('M0 160 Q92 146 184 160 V180 H0Z', '#ffffff', 0.92, '#bbf7d0'),
    },
    strip: {
      back: garland(STRIP_WIDTH, 1, 6, 22),
      motifs: [
        [17, 62, 1.6, -12],
        [23, 112, 1.6, 10],
      ],
      front: ground('M0 158 Q20 150 40 158 V180 H0Z', '#ffffff', 0.92, '#bbf7d0'),
    },
  },
  tet: {
    tint: '#ef4444',
    wide: {
      back: branch('M-4 30 Q56 56 108 40 T190 52'),
      motifs: [
        [26, 40, 1.3, 15],
        [60, 48, 1.1, -10],
        [94, 42, 1.4, 25],
        [130, 42, 1, 0],
        [166, 50, 1.2, -20],
        [50, 86, 0.5, 30],
        [120, 92, 0.5, 0],
        [84, 118, 0.45, -20],
      ],
      front: envelope(40, 142, -12, 1.5) + envelope(92, 152, 6, 1.6) + envelope(146, 140, 10, 1.5),
    },
    strip: {
      back: branch('M10 -4 Q30 46 16 92 T24 130'),
      motifs: [
        [16, 24, 1.3, 15],
        [25, 58, 1.1, -10],
        [17, 94, 1.3, 25],
        [24, 124, 0.9, 0],
      ],
      front: envelope(20, 158, -8, 1.4),
    },
  },
  midautumn: {
    tint: '#6366f1',
    wide: {
      back:
        moon(146, 46, 22) + hangingString(32, 72) + hangingString(72, 104) + hangingString(108, 58),
      motifs: [
        [32, 82, 1.8],
        [72, 113, 1.5],
        [108, 66, 1.3],
      ],
    },
    strip: {
      back: moon(20, 22, 9) + hangingString(9, 78) + hangingString(31, 124),
      motifs: [
        [9, 86, 1.2],
        [31, 132, 1.2],
      ],
    },
  },
  rain: {
    tint: '#64748b',
    wide: {
      back:
        cloud(44, 26) +
        cloud(132, 22, 0.85) +
        cloud(92, 58, 0.7) +
        ground('M32 168 a60 6 0 1 0 120 0 a60 6 0 1 0 -120 0Z', '#60a5fa', 0.35),
      motifs: [
        [28, 72, 0.8],
        [60, 92, 0.75],
        [100, 80, 0.8],
        [140, 94, 0.75],
        [170, 72, 0.7],
        [40, 120, 0.8],
        [84, 130, 0.75],
        [124, 122, 0.8],
        [160, 134, 0.7],
      ],
    },
    strip: {
      back:
        cloud(20, 22, 0.9) + ground('M4 168 a16 4 0 1 0 32 0 a16 4 0 1 0 -32 0Z', '#60a5fa', 0.35),
      motifs: [
        [12, 56, 0.8],
        [28, 76, 0.75],
        [14, 100, 0.8],
        [26, 122, 0.75],
        [16, 144, 0.7],
      ],
    },
  },
}

function tintRect(width: number, tint: string): string {
  return `<rect width='${String(width)}' height='${String(H)}' rx='12' fill='${tint}' fill-opacity='.14'/>`
}

// The outer group places the motif; the inner one is what the CSS sways, so the two transforms do not clash.
function placed(season: Season, [x, y, scale, angle = 0]: Placement, index: number): string {
  return (
    `<g transform='translate(${String(x)} ${String(y)}) rotate(${String(angle)}) scale(${String(scale)})'>` +
    `<g class='season-motif' style='animation-delay:-${String(index * 0.7)}s'>${SCENES[season].motif ?? seasonMotif(season)}</g></g>`
  )
}

function draw(season: Season, layout: Layout, width: number): string {
  return (
    tintRect(width, SCENES[season].tint) +
    layout.back +
    layout.motifs.map((placement, index) => placed(season, placement, index)).join('') +
    (layout.front ?? '')
  )
}

export function seasonScene(season: Season): string {
  return draw(season, SCENES[season].wide, SCENE_WIDTH)
}

export function seasonStrip(season: Season): string {
  return draw(season, SCENES[season].strip, STRIP_WIDTH)
}

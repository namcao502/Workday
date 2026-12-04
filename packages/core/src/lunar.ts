// The Vietnamese lunar calendar (UTC+7), Ho Ngoc Duc's algorithm: new moons and solar terms from astronomical
// series, month 11 holding the winter solstice, a leap month being the first without a major solar term.
// It reproduces season.ts's Tet and Mid-Autumn tables (lunar.test.ts).

export interface LunarDate {
  readonly day: number
  readonly month: number // 1-12
  readonly year: number
  readonly leap: boolean // the repeated month of a leap year
}

const TIME_ZONE = 7
const SYNODIC_MONTH = 29.530588853
const NEW_MOON_EPOCH = 2415021.076998695 // the new moon of 1900-01-01, Julian day
const DEGREE = Math.PI / 180

function julianDay(day: number, month: number, year: number): number {
  const a = Math.floor((14 - month) / 12)
  const y = year + 4800 - a
  const m = month + 12 * a - 3
  return (
    day +
    Math.floor((153 * m + 2) / 5) +
    365 * y +
    Math.floor(y / 4) -
    Math.floor(y / 100) +
    Math.floor(y / 400) -
    32045
  )
}

function fromJulianDay(jd: number): string {
  const a = jd + 32044
  const b = Math.floor((4 * a + 3) / 146097)
  const c = a - Math.floor((b * 146097) / 4)
  const d = Math.floor((4 * c + 3) / 1461)
  const e = c - Math.floor((1461 * d) / 4)
  const m = Math.floor((5 * e + 2) / 153)
  const day = e - Math.floor((153 * m + 2) / 5) + 1
  const month = m + 3 - 12 * Math.floor(m / 10)
  const year = b * 100 + d - 4800 + Math.floor(m / 10)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${String(year).padStart(4, '0')}-${pad(month)}-${pad(day)}`
}

// The k-th new moon after 1900-01-01, as a fractional Julian day.
function newMoon(k: number): number {
  const t = k / 1236.85
  const t2 = t * t
  const t3 = t2 * t
  const sin = (degrees: number): number => Math.sin(degrees * DEGREE)
  const mean = 2415020.75933 + 29.53058868 * k + 0.0001178 * t2 - 0.000000155 * t3
  const jd1 = mean + 0.00033 * sin(166.56 + 132.87 * t - 0.009173 * t2)
  const sun = 359.2242 + 29.10535608 * k - 0.0000333 * t2 - 0.00000347 * t3
  const moon = 306.0253 + 385.81691806 * k + 0.0107306 * t2 + 0.00001236 * t3
  const node = 21.2964 + 390.67050646 * k - 0.0016528 * t2 - 0.00000239 * t3
  const correction =
    (0.1734 - 0.000393 * t) * sin(sun) +
    0.0021 * sin(2 * sun) -
    0.4068 * sin(moon) +
    0.0161 * sin(2 * moon) -
    0.0004 * sin(3 * moon) +
    0.0104 * sin(2 * node) -
    0.0051 * sin(sun + moon) -
    0.0074 * sin(sun - moon) +
    0.0004 * sin(2 * node + sun) -
    0.0004 * sin(2 * node - sun) -
    0.0006 * sin(2 * node + moon) +
    0.001 * sin(2 * node - moon) +
    0.0005 * sin(2 * moon + sun)
  const deltaT =
    t < -11
      ? 0.001 + 0.000839 * t + 0.0002261 * t2 - 0.00000845 * t3 - 0.000000081 * t * t3
      : -0.000278 + 0.000265 * t + 0.000262 * t2
  return jd1 + correction - deltaT
}

function newMoonDay(k: number): number {
  return Math.floor(newMoon(k) + 0.5 + TIME_ZONE / 24)
}

// The sun's longitude at the start of a day, as one of the 12 major solar terms (0-11).
function solarTerm(dayNumber: number): number {
  const t = (dayNumber - 0.5 - TIME_ZONE / 24 - 2451545.0) / 36525
  const t2 = t * t
  const anomaly = 357.5291 + 35999.0503 * t - 0.0001559 * t2 - 0.00000048 * t * t2
  const meanLongitude = 280.46645 + 36000.76983 * t + 0.0003032 * t2
  const center =
    (1.9146 - 0.004817 * t - 0.000014 * t2) * Math.sin(DEGREE * anomaly) +
    (0.019993 - 0.000101 * t) * Math.sin(DEGREE * 2 * anomaly) +
    0.00029 * Math.sin(DEGREE * 3 * anomaly)
  const longitude = (meanLongitude + center) * DEGREE
  const normalized = longitude - Math.PI * 2 * Math.floor(longitude / (Math.PI * 2))
  return Math.floor((normalized / Math.PI) * 6)
}

// The first day of the lunar month 11 (the one holding the winter solstice) of a solar year.
function month11(year: number): number {
  const k = Math.floor((julianDay(31, 12, year) - 2415021) / SYNODIC_MONTH)
  const start = newMoonDay(k)
  return solarTerm(start) >= 9 ? newMoonDay(k - 1) : start
}

// Months after month 11 until the first one with no major solar term: the leap month.
function leapMonthOffset(month11Start: number): number {
  const k = Math.floor((month11Start - NEW_MOON_EPOCH) / SYNODIC_MONTH + 0.5)
  let index = 1
  let last = solarTerm(newMoonDay(k + index))
  let term = solarTerm(newMoonDay(k + index + 1))
  index += 1
  while (term !== last && index < 14) {
    last = term
    index += 1
    term = solarTerm(newMoonDay(k + index))
  }
  return index - 1
}

// "YYYY-MM-DD" to its lunar date.
export function solarToLunar(date: string): LunarDate {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number)
  const dayNumber = julianDay(day, month, year)
  const k = Math.floor((dayNumber - NEW_MOON_EPOCH) / SYNODIC_MONTH)
  const nextStart = newMoonDay(k + 1)
  const monthStart = nextStart > dayNumber ? newMoonDay(k) : nextStart
  const thisEleven = month11(year)
  const [first, second, lunarYear] =
    thisEleven >= monthStart
      ? [month11(year - 1), thisEleven, year]
      : [thisEleven, month11(year + 1), year + 1]
  const diff = Math.floor((monthStart - first) / 29)
  let lunarMonth = diff + 11
  let leap = false
  if (second - first > 365) {
    const leapDiff = leapMonthOffset(first)
    if (diff >= leapDiff) {
      lunarMonth = diff + 10
      leap = diff === leapDiff
    }
  }
  if (lunarMonth > 12) {
    lunarMonth -= 12
  }
  return {
    day: dayNumber - monthStart + 1,
    month: lunarMonth,
    year: lunarMonth >= 11 && diff < 4 ? lunarYear - 1 : lunarYear,
    leap,
  }
}

// A lunar date to "YYYY-MM-DD"; null for a leap month the year does not have.
export function lunarToSolar(lunar: LunarDate): string | null {
  const [first, second] =
    lunar.month < 11
      ? [month11(lunar.year - 1), month11(lunar.year)]
      : [month11(lunar.year), month11(lunar.year + 1)]
  const k = Math.floor(0.5 + (first - NEW_MOON_EPOCH) / SYNODIC_MONTH)
  let offset = (lunar.month - 11 + 12) % 12
  if (second - first > 365) {
    const leapOffset = leapMonthOffset(first)
    const leapMonth = (leapOffset - 2 + 12) % 12
    if (lunar.leap && lunar.month !== leapMonth) {
      return null
    }
    if (lunar.leap || offset >= leapOffset) {
      offset += 1
    }
  } else if (lunar.leap) {
    return null
  }
  return fromJulianDay(newMoonDay(k + offset) + lunar.day - 1)
}

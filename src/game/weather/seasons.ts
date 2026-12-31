import { Color, MathUtils } from 'three'
import type { WeatherId } from './settings'

export type Season = 'winter' | 'spring' | 'summer' | 'autumn'

export interface SeasonSpec {
  name: string
  /** Day of the year, 1 to 365, when it looks most like itself. In between, colours blend. */
  peak: number
  /** How often each weather comes: 4 is twice as often as 2, 0 only comes after another. One that is not here never comes. */
  weather: Partial<Record<WeatherId, number>>
  /** Where the wind comes from, in degrees: 0 is north, 90 east. */
  wind: number
  /** Red, green and blue that multiply the colour of the grass. */
  grass: [number, number, number]
  /** Of the trees that change through the year. The cedars stay green. */
  leaves: number
  /** Dead leaves on the ground: how many, 0 to 1, and their colour. They also fall from the trees while there are more than half. */
  fallen: number
  litter: number
  /** What grows in the fields, and in the rice paddies: flooded in spring, golden before the harvest. */
  field: number
  paddy: number
}

/**
 * As in the mountains of Gunma: dry and snowy winters, thunder in summer, rain and mist in autumn.
 * What falls is rain or snow by the temperature of the place: see `climate`. In winter, a dry wind comes down from the north-west.
 */
export const seasons: Record<Season, SeasonSpec> = {
  winter: { name: 'hiver', peak: 20, weather: { lightSnow: 2, snow: 2, blizzard: 1, ice: 3, clear: 3, fog: 1 }, wind: 315, grass: [1.25, 1, 0.8], leaves: 0x4d4238, fallen: 0.4, litter: 0x5a4330, field: 0x5d5440, paddy: 0x776b4c },
  spring: { name: 'printemps', peak: 115, weather: { clear: 5, drizzle: 3, rain: 2, fog: 1 }, wind: 225, grass: [0.95, 1.3, 0.75], leaves: 0x7d9a48, fallen: 0.12, litter: 0x5f4a34, field: 0x5c7338, paddy: 0x56625a },
  summer: { name: 'été', peak: 205, weather: { clear: 5, storm: 3, afterStorm: 0, downpour: 2, rain: 1 }, wind: 135, grass: [0.75, 1.15, 0.65], leaves: 0x3d5e2a, fallen: 0.03, litter: 0x5c5630, field: 0x43622b, paddy: 0x587f33 },
  autumn: { name: 'automne', peak: 305, weather: { rain: 4, drizzle: 3, fog: 2, downpour: 2, clear: 3 }, wind: 20, grass: [1.1, 1, 0.85], leaves: 0xa2471c, fallen: 1, litter: 0xa05a24, field: 0x666637, paddy: 0x9c843c },
}

const YEAR = 365
const ORDER = Object.keys(seasons) as Season[]

/** December starts winter, March spring, and so on. `date` is in universal time, as in `Clock`. */
export const seasonOf = (date: Date): Season => ORDER[Math.floor(((date.getUTCMonth() + 1) % 12) / 3)]!

/** Days of the year when the leaves fall, then when they come back: the first tree, and the last. */
export const bareSettings = { fall: [318, 348], back: [88, 116] } as const
/** Share of the trees without leaves, among those that lose them. */
export const barenessOn = (day: number) => (day > 200 ? MathUtils.smoothstep(day, ...bareSettings.fall) : 1 - MathUtils.smoothstep(day, ...bareSettings.back))

const COLORS = ['leaves', 'litter', 'field', 'paddy'] as const
export type SeasonColors = Record<'grass' | (typeof COLORS)[number], Color>

/** Colours on a day of the year, between two seasons. Returns how many dead leaves lie on the ground, 0 to 1. */
export function blendSeasons(day: number, colors: SeasonColors): number {
  const first = ORDER.findLast((id) => seasons[id].peak <= day) ?? 'autumn'
  const [from, to] = [seasons[first], seasons[ORDER[(ORDER.indexOf(first) + 1) % ORDER.length]!]]
  const since = (a: number, b: number) => (b - a + YEAR) % YEAR
  const share = MathUtils.smoothstep(since(from.peak, day) / since(from.peak, to.peak), 0, 1)
  colors.grass.setRGB(...from.grass).lerp(other.setRGB(...to.grass), share)
  for (const name of COLORS) colors[name].set(from[name]).lerp(other.set(to[name]), share)
  return MathUtils.lerp(from.fallen, to.fallen, share)
}
const other = new Color()

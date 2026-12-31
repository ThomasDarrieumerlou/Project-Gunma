// How well each piece of road is kept: new, worn, broken, bumpy, muddy or never paved. Deduced: no open data gives it.
import { MathUtils } from 'three'
import { texelAt, noiseAt } from './scenery/surfaces'
import { reliefSettings } from './scenery/surfaceSettings'
import { POINT_SPACING, type Track } from './track'
import { dampAt } from './weather/puddles'

const { clamp, lerp, smoothstep } = MathUtils

export type RoadStateId = 'clean' | 'worn' | 'damaged' | 'bumpy' | 'earthy' | 'dirt'

/** What a state gives to a road. Between two states, every number goes gradually from one to the other. */
export interface RoadLook {
  /** -1: new and dark. 0: ordinary. 1: pale and cracked all over. */
  wear: number
  /** Potholes, some of them filled, and bumps, 0 to 1. */
  holes: number
  bumps: number
  /** Earth on the road: 0.5 leaves some asphalt, 1 hides it. */
  dirt: number
  /** Added to the wear of the paint: -0.2 is new, 0.3 half gone, 0.8 gone. */
  paint: number
  /** Share of the grip left to the tyres. */
  grip: number
  /** Tyre marks in the bends and before the stops: 0, none; 1, at each of them. */
  skids: number
}

interface RoadStateSpec extends Omit<RoadLook, 'paint'> {
  name: string
  /** Drawn by chance for each section: a broken road may have been painted again. */
  paint: [least: number, most: number]
  /** How often it comes on a wide road in town, and on a small one in the woods. */
  odds: [kept: number, neglected: number]
  /** Metres of a section. */
  length: [least: number, most: number]
  /** Only on roads narrower than this between their lines, without a number, and out of the towns. */
  narrowerThan?: number
}

export const roadStates: Record<RoadStateId, RoadStateSpec> = {
  clean: { name: 'Propre', wear: -1, holes: 0, bumps: 0, dirt: 0, paint: [-0.2, -0.12], grip: 1, skids: 0.35, odds: [5, 0.3], length: [120, 320] },
  worn: { name: 'Légèrement dégradée', wear: 0.3, holes: 0.04, bumps: 0.12, dirt: 0.03, paint: [-0.05, 0.16], grip: 1, skids: 0.6, odds: [4, 2.5], length: [100, 260] },
  damaged: { name: 'Dégradée', wear: 1, holes: 0.5, bumps: 0.4, dirt: 0.12, paint: [0.12, 0.5], grip: 0.98, skids: 0.5, odds: [0.7, 3], length: [70, 200] },
  bumpy: { name: 'Cabossée', wear: 0.6, holes: 1, bumps: 1, dirt: 0.1, paint: [0.05, 0.35], grip: 0.96, skids: 0.4, odds: [0.35, 2], length: [40, 110] },
  earthy: { name: 'Terreuse', wear: 0.5, holes: 0.2, bumps: 0.4, dirt: 0.5, paint: [0.1, 0.4], grip: 0.92, skids: 0.1, odds: [0.15, 2], length: [50, 140] },
  dirt: { name: 'Chemin de terre', wear: 0.8, holes: 0.4, bumps: 0.9, dirt: 1, paint: [0.9, 0.9], grip: 0.8, skids: 0, odds: [0, 7], length: [90, 260], narrowerThan: 4.6 },
}

export const roadStateSettings = {
  /** Metres to go from a state to the next. */
  blend: 40,
  /** Around a junction, both roads have the same ordinary asphalt: up to the first distance, then less until the second. */
  junction: [14, 50] as const,
}

/** An ordinary road, as where nothing is known. */
export const ORDINARY: RoadLook = { wear: 0, holes: 0, bumps: 0, dirt: 0, paint: 0, grip: 1, skids: 0.4 }
const KEYS = Object.keys(ORDINARY) as (keyof RoadLook)[]
const IDS = Object.keys(roadStates) as RoadStateId[]

interface Profile {
  looks: Record<keyof RoadLook, Float32Array>
  sections: { from: number; to: number; id: RoadStateId }[]
}
const profiles = new WeakMap<object, Profile>()

/** How little a road is looked after at a point, 0 to 1: narrow, high, damp and in the woods rather than wide and in town. */
function neglectAt(track: Track, i: number): number {
  const narrow = 1 - smoothstep(track.carriageways[i]!, 4, 7)
  const [left, right] = [track.roadsideAt(i, -1), track.roadsideAt(i, 1)]
  const woods = (Number(left.soil === 'leaves') + Number(right.soil === 'leaves')) / 2
  const frost = smoothstep(track.points[i]![1], 700, 1100)
  return clamp(0.05 + 0.6 * narrow + 0.15 * woods + 0.12 * frost + 0.15 * dampAt(track, i) - (left.isTown || right.isTown ? 0.2 : 0), 0, 1)
}

/** Cuts a road into sections and gives each a state. The same at each start. Without this call, a road is ordinary. */
export function layStates(track: Track, seed: number): void {
  const { points } = track
  const count = points.length
  let state = (Math.imul(seed + 1, 48271) >>> 0) % 2147483647 || 1
  const random = () => (state = (state * 16807) % 2147483647) / 2147483647
  for (let k = 0; k < 3; k++) random()

  const looks = Object.fromEntries(KEYS.map((key) => [key, new Float32Array(count)])) as Profile['looks']
  const sections: Profile['sections'] = []
  for (let from = 0; from < count; ) {
    const middle = Math.min(count - 1, from + 40 / POINT_SPACING)
    const neglect = neglectAt(track, middle)
    const isTown = track.roadsideAt(middle, -1).isTown || track.roadsideAt(middle, 1).isTown
    const isNumbered = /^Route \d/.test(track.nameAt(middle)) // all of them have asphalt
    const odds = IDS.map((id) => {
      const { odds: [kept, neglected], narrowerThan } = roadStates[id]
      if (id === sections.at(-1)?.id || (narrowerThan && (isTown || isNumbered || track.carriageways[middle]! >= narrowerThan))) return 0
      return lerp(kept, neglected, neglect)
    })
    let ticket = random() * odds.reduce((sum, value) => sum + value, 0)
    const id = IDS[Math.max(0, odds.findIndex((value) => (ticket -= value) < 0))]!
    const { length, paint, narrowerThan, ...spec } = roadStates[id]
    let to = Math.min(count, from + Math.round(lerp(...length, random()) / POINT_SPACING))
    // It ends where the road gets wide or reaches the houses.
    if (narrowerThan) for (let i = from + 1; i < to; i++) if (track.carriageways[i]! >= narrowerThan || track.roadsideAt(i, -1).isTown || track.roadsideAt(i, 1).isTown) to = i
    const look = { ...spec, paint: lerp(...paint, random()) }
    for (const key of KEYS) looks[key].fill(look[key], from, to)
    sections.push({ from, to: to - 1, id })
    from = to
  }

  // Nothing grows nor washes down in a tunnel, and the deck of a bridge stays flat.
  const clear = (stretches: { from: number; to: number }[], keys: (keyof RoadLook)[]) =>
    stretches.forEach(({ from, to }) => keys.forEach((key) => looks[key].fill(ORDINARY[key], from, to + 1)))
  clear(track.tunnels, ['holes', 'bumps', 'dirt', 'grip'])
  clear(track.bridges, ['holes', 'bumps'])

  const reach = Math.round(roadStateSettings.blend / 4 / POINT_SPACING)
  const calm = calmOf(track)
  for (const key of KEYS) {
    const smooth = average(average(looks[key], reach), reach)
    looks[key] = smooth.map((value, i) => lerp(ORDINARY[key], value, calm[i]!))
  }
  profiles.set(track, { looks, sections })
}

/** 0 at the junctions, 1 away from them. */
function calmOf(track: Track): Float32Array {
  const [near, far] = roadStateSettings.junction
  const calm = new Float32Array(track.points.length).fill(1)
  const quiet = (at: number) => {
    const reach = Math.ceil(far / POINT_SPACING)
    for (let i = Math.max(0, at - reach); i <= Math.min(calm.length - 1, at + reach); i++) {
      calm[i] = Math.min(calm[i]!, smoothstep(Math.abs(i - at) * POINT_SPACING, near, far))
    }
  }
  for (const { at } of track.links) quiet(at)
  track.points.forEach((_, i) => track.isUnder(i) && !(track.isUnder(i - 1) && track.isUnder(i + 1)) && quiet(i))
  return calm.map((value, i) => (track.isUnder(i) ? 0 : value))
}

/** Mean of the values up to `reach` away. */
function average(values: Float32Array, reach: number): Float32Array {
  const last = values.length - 1
  let sum = 0
  for (let k = -reach; k <= reach; k++) sum += values[clamp(k, 0, last)]!
  return values.map((_, i) => {
    const mean = sum / (2 * reach + 1)
    sum += values[Math.min(last, i + reach + 1)]! - values[Math.max(0, i - reach)]!
    return mean
  })
}

/** One number of the state at a point of the road. */
export const roadStateAt = (track: object, index: number, key: keyof RoadLook): number => profiles.get(track)?.looks[key][index] ?? ORDINARY[key]

/** What the graphics card must know of a point of the road: see STATE_ATTRIBUTE. */
export const roadStateBytes = (track: Track, i: number): number[] =>
  [roadStateAt(track, i, 'wear'), roadStateAt(track, i, 'holes'), roadStateAt(track, i, 'bumps'), 1 - roadStateAt(track, i, 'dirt')].map((value) => Math.round(127 * value))

/** The sections of a road, by their first and last points. */
export const sectionsOf = (track: Track): Profile['sections'] => profiles.get(track)?.sections ?? []

/** Metres above or below the flat road at a spot. The same places as `RELIEF`, in GLSL: the car feels what is drawn. */
export function reliefAt(track: Track, index: number, x: number, z: number): number {
  const [holes, bumps] = [roadStateAt(track, index, 'holes'), roadStateAt(track, index, 'bumps')]
  if (holes < 0.01 && bumps < 0.01) return 0
  const { depth, bump, cell, share, radius } = reliefSettings
  let height = bump * bumps * (noiseAt(z / 23, x / 23) - 0.5)
  const [col, row] = [Math.floor(x / cell), Math.floor(z / cell)]
  const luck = texelAt(col, row)
  if (luck[3] < share * holes && luck[1] > 0.4) {
    const more = texelAt(col + 37, row + 91)
    const dx = (x / cell - col - 0.5 - 0.4 * (more[3] - 0.5)) * (0.75 + 0.6 * more[0])
    const dz = (z / cell - row - 0.5 - 0.4 * (luck[2] - 0.5)) * (1.35 - 0.6 * more[0])
    const far = (Math.hypot(dx, dz) * cell) / lerp(...radius, more[2])
    height -= depth * (1 - smoothstep(far, 0.45, 1))
  }
  return height
}

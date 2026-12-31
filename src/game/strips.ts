// What a wheel feels as it rolls over it: bars of thick paint, joints of a bridge, iron lids, edges of a repair.
import { MathUtils } from 'three'
import { roadDetails } from './roadDetails'
import { roadStateAt } from './roadStates'
import { lateralOf } from './scenery/groundMarks'
import { asphaltSettings } from './scenery/surfaceSettings'
import { texelAt } from './scenery/surfaces'
import { POINT_SPACING, type Mark, type Track } from './track'

export type Bump = keyof typeof roadDetails.bumps
/** `at`: road points from the start. `middle` and `half`: metres across the road. */
interface Strip {
  at: number
  middle: number
  half: number
  kind: Bump
}

/** Something found once for each road, then kept. */
function perTrack<T>(find: (track: Track) => T): (track: Track) => T {
  const known = new WeakMap<Track, T>()
  return (track) => {
    let found = known.get(track)
    if (!found) known.set(track, (found = find(track)))
    return found
  }
}

/** The lids of the sewers of a road. By chance, but the same each time: no open data gives them. */
export const coversOf = perTrack((track): Mark[] => {
  const { every, radius, aside } = roadDetails.covers
  const found: Mark[] = []
  let seed = (track.points.length * 6271) % 2147483647
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const isTaken = (at: number) => track.marks.some((mark) => Math.abs(mark.at - at) * POINT_SPACING < 10)
  for (let at = 20; at < track.points.length - 20; at += Math.round(MathUtils.lerp(...every, random()) / POINT_SPACING)) {
    const [side, shift] = [random() < 0.5 ? -1 : 1, (2 * random() - 1) * aside] as const
    const isTown = track.roadsideAt(at, -1).isTown || track.roadsideAt(at, 1).isTown
    if (!isTown || track.isUnder(at) || track.isCrossing(at, 3) || track.isInTunnel(at) || track.bedAt(at, 1) !== null || isTaken(at)) continue
    const isShared = track.lanesAhead[at]! > 0 && track.lanesAhead[at]! < track.lanes[at]!
    // Its middle halfway between two road points: it then lies flat.
    found.push({ at: at + 0.5 + radius / POINT_SPACING, facing: 1, lane: null, shift: (isShared ? (side * track.carriageways[at]!) / 4 : 0) + shift, kind: 'cover', reason: 'deduced' })
  }
  return found
})

/** Both ends of the repairs, where the shader of the asphalt draws them. */
function seamsOf(track: Track): Strip[] {
  const { repairEvery, repairOdds } = asphaltSettings
  const found: Strip[] = []
  for (let piece = 0; piece * repairEvery < track.points.length * POINT_SPACING; piece++) {
    const lanes = track.lanes[Math.min(track.points.length - 1, Math.round((piece * repairEvery) / POINT_SPACING))]!
    for (let lane = 0; lane < lanes; lane++) {
      const luck = texelAt(piece, lane * 37 + piece * 5)[3]
      for (const share of [0.08, 0.35 + 0.55 * ((luck * 97) % 1)]) {
        const at = ((piece + share) * repairEvery) / POINT_SPACING
        const i = Math.round(at)
        if (i >= track.points.length || track.lanes[i] !== lanes || track.isUnder(i)) continue
        const wear = roadStateAt(track, i, 'wear')
        const odds = (1 - Math.max(0, -wear)) / repairOdds + 0.12 * Math.max(0, wear) + 0.3 * roadStateAt(track, i, 'bumps')
        if (luck > odds || roadStateAt(track, i, 'dirt') > 0.5) continue
        const half = track.carriageways[i]! / lanes / 2
        found.push({ at, middle: (2 * lane + 1 - lanes) * half, half: 0.88 * half, kind: 'seam' })
      }
    }
  }
  return found
}

const stripsOf = perTrack((track) => {
  const laneHalf = (at: number) => track.carriageways[at]! / track.lanes[at]! / 2
  const strips: Strip[] = [
    ...track.marks.filter(({ kind }) => kind === 'bar').map((mark) => ({ at: mark.at, middle: lateralOf(track, mark), half: laneHalf(mark.at), kind: 'bar' as const })),
    ...track.bridges.flatMap(({ from, to }) => [from, to].map((at) => ({ at, middle: 0, half: Infinity, kind: 'joint' as const }))),
    ...coversOf(track).map((mark) => ({ at: Math.floor(mark.at) + 0.5, middle: mark.shift!, half: roadDetails.covers.radius, kind: 'cover' as const })),
    ...seamsOf(track),
  ]
  return Map.groupBy(strips, ({ at }) => Math.floor(at))
})

/** The hardest thing an axle rolls over between two places along the road, in road points. `lateral` is its middle, `halfWidth` half of the axle. */
export function crossedAt(track: Track, before: number, now: number, lateral: number, halfWidth: number): Bump | null {
  const [from, to] = [Math.min(before, now), Math.max(before, now)]
  const { bumps } = roadDetails
  let hardest: Bump | null = null
  for (let i = Math.floor(from); i <= to; i++) {
    for (const { at, middle, half, kind } of stripsOf(track).get(i) ?? []) {
      if (at <= from || at > to || Math.abs(Math.abs(lateral - middle) - halfWidth) >= half) continue
      if (!hardest || bumps[kind] > bumps[hardest]) hardest = kind
    }
  }
  return hardest
}

/** Bands of rough red asphalt, by road point. */
const coatingsOf = perTrack((track) => {
  const LENGTH = 2 // metres, as drawn in groundMarks.ts
  const bands = track.marks.filter(({ kind }) => kind === 'grip')
  return Map.groupBy(
    bands.flatMap((mark) => Array.from({ length: LENGTH / POINT_SPACING }, (_, k) => ({ i: mark.facing > 0 ? mark.at - 1 - k : mark.at + k, mark }))),
    ({ i }) => i,
  )
})

/** Whether the middle of the car is over rough red asphalt. */
export function isCoated(track: Track, index: number, lateral: number): boolean {
  return coatingsOf(track).get(index)?.some(({ mark }) => Math.abs(lateral - lateralOf(track, mark)) < track.carriageways[mark.at]! / track.lanes[mark.at]! / 2) ?? false
}

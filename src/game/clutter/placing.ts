// Where things lie on the roads. By chance, but the same each time.
import { MathUtils, Matrix4, Vector3 } from 'three'
import { curvatureAt } from '../scenery/wear'
import { POINT_SPACING, type Track } from '../track'
import { stormSettings, worksSettings, type ClutterKind } from './settings'

const { lerp } = MathUtils
const WALL = 2 // step of the ground beside a road: 2.5 m away

export interface Placed {
  kind: ClutterKind
  track: Track
  index: number
  /** Of its foot. It looks (z) at the cars it is for. */
  place: Matrix4
  /** It lies there when `debris` is above this. Null: always. */
  luck: number | null
}

/** A closed lane, for its fresh asphalt. `side`: of the road. */
export interface Works {
  track: Track
  from: number
  to: number
  side: -1 | 1
}

const createRandom = (seed: number) => {
  let state = (Math.imul(seed + 1, 48271) >>> 0) % 2147483647 || 1
  const next = () => (state = (state * 16807) % 2147483647) / 2147483647
  next()
  return next
}

const UP = new Vector3(0, 1, 0)
/** At a place of a road, turned by `angle` from those who come towards its start. */
function stand(track: Track, index: number, lateral: number, facing: -1 | 1, angle = 0, lift = 0): Matrix4 {
  const [dirX, dirZ] = track.directionAt(index)
  const front = new Vector3(-dirX * facing, 0, -dirZ * facing).applyAxisAngle(UP, angle)
  return new Matrix4().makeBasis(UP.clone().cross(front), UP, front).setPosition(...track.pointAt(index, lateral, lift))
}

/** Branches under the trees, stones at the foot of the slopes. `treesAt`: how thick the wood is, 0 to 1. */
export function placeStorm(tracks: Track[], treesAt: (x: number, z: number) => number, settings = stormSettings): Placed[] {
  return tracks.flatMap((track, seed) => {
    const random = createRandom(1000 + seed)
    const found: Placed[] = []
    const step = settings.every / POINT_SPACING
    for (let i = step; i < track.points.length - step; i += step) {
      const index = Math.round(i + (random() - 0.5) * step)
      const [pick, across, turn, luck] = [random(), random(), random() * 2 * Math.PI, random()]
      const side = random() < 0.5 ? -1 : 1
      if (track.isUnder(index) || track.isInTunnel(index)) continue
      const edge = (side < 0 ? track.left : track.right)[index]!
      const add = (kind: ClutterKind, lateral: number) => found.push({ kind, track, index, place: stand(track, index, side * lateral, 1, turn), luck })
      const [x, , z] = track.pointAt(index, side * (edge + 7), 0)
      if (pick < settings.branches * treesAt(x, z)) add('branch', edge * across)
      const rise = (side < 0 ? track.verges.left : track.verges.right)[index]![WALL] ?? 0
      if (rise < settings.steep || 1 - pick > settings.stones) continue
      const isBig = (1 - pick) / settings.stones < settings.rocks
      // The big ones stop where they fall: there is always room to pass.
      const isWide = track.left[index]! + track.right[index]! > settings.room
      if (isBig && isWide) add('rock', edge - 0.7 * across)
      else if (isBig) continue
      else for (let k = 0; k < 3; k++) add('stone', edge * (1 - 0.8 * random()))
    }
    return found
  })
}

/** Closed lanes on wide and quiet stretches, away from the junctions, with all that announces them. */
export function placeWorks(tracks: Track[], settings = worksSettings): { works: Works[]; things: Placed[] } {
  const works: Works[] = []
  const things: Placed[] = []
  tracks.forEach((track, seed) => {
    const random = createRandom(5000 + seed)
    const { points, lanes, lanesAhead, carriageways } = track
    const metres = (value: number) => Math.round(value / POINT_SPACING)
    const links = track.links.map(({ at }) => at)
    const isFree = (from: number, to: number) => {
      if (from < 0 || to >= points.length || links.some((at) => at > from - metres(settings.junction) && at < to + metres(settings.junction))) return false
      if (track.marks.some(({ kind, at }) => kind === 'melody' && at > from - 330 && at < to + 330)) return false
      for (let i = from; i <= to; i++) {
        if (lanes[i] !== 2 || lanesAhead[i] !== 1 || carriageways[i]! < settings.width || curvatureAt(points, i) > 1 / settings.radius) return false
        if (track.isUnder(i) || track.isInTunnel(i) || track.isCrossing(i, 5) || track.bedAt(i, 1) !== null) return false
      }
      return true
    }
    for (let next = metres(lerp(...settings.every, random()) / 2); next < points.length; next += 10) {
      const length = metres(lerp(...settings.length, random()))
      if (!isFree(next, next + length)) continue
      const side = random() < 0.5 ? -1 : 1
      const [from, to] = [next, next + length]
      works.push({ track, from, to, side })
      const middle = (side * carriageways[from]!) / 4
      const add = (kind: ClutterKind, index: number, lateral: number, facing: -1 | 1) => things.push({ kind, track, index, place: stand(track, index, lateral, facing), luck: null })
      // Those who drive on the closed lane come from this end.
      const facing = side < 0 ? 1 : -1
      const taper = metres(settings.taper)
      for (let i = from; i <= to; i += i < from + taper || i >= to - taper ? 3 : settings.cones) {
        const share = Math.min(1, (i - from) / taper, (to - i) / taper)
        add('cone', i, side * lerp(carriageways[i]! / 2, 0.3, share), facing)
      }
      for (const i of [from + taper, to - taper]) for (const off of [-0.65, 0.65]) add('barricade', i, middle + off, i === from + taper ? 1 : -1)
      add('arrow', facing > 0 ? from + taper + 2 : to - taper - 2, middle, facing)
      for (const [i, way] of [[from - metres(settings.notice), 1], [to + metres(settings.notice), -1]] as const) {
        if (i < 0 || i >= points.length || track.isUnder(i) || track.isInTunnel(i) || track.bedAt(i, 1) !== null) continue
        const [x, y, z] = track.standAt(i, -way as -1 | 1)
        things.push({ kind: 'notice', track, index: i, place: stand(track, i, 0, way).setPosition(x, y, z), luck: null })
      }
      next = to + metres(lerp(...settings.every, random()))
    }
  })
  return { works, things }
}

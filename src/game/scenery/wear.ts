import { MathUtils } from 'three'
import { roadStateAt } from '../roadStates'
import { POINT_SPACING, type Track } from '../track'
import { paintSettings } from './surfaceSettings'

const LOOK = 10 / POINT_SPACING // points each way to measure a bend

/** Of the road at a point, in radians per metre. */
export function curvatureAt(points: Track['points'], i: number): number {
  const [[ax, , az], [bx, , bz], [cx, , cz]] = [points[Math.max(0, i - LOOK)]!, points[i]!, points[Math.min(points.length - 1, i + LOOK)]!]
  const turn = Math.atan2((bx - ax) * (cz - bz) - (bz - az) * (cx - bx), (bx - ax) * (cx - bx) + (bz - az) * (cz - bz))
  return Math.abs(turn) / (LOOK * POINT_SPACING)
}

/** How much more the paint is worn, as the state of the road wants, at a point and an offset from the middle, on top of its age. */
export function createWear(track: Pick<Track, 'points' | 'lanes' | 'carriageways' | 'stopLines' | 'links' | 'crossings'>, settings = paintSettings.wear): (i: number, offset: number) => number {
  const { points, lanes, carriageways, stopLines, links, crossings } = track
  const busy = [...stopLines, ...links].map(({ at }) => at).concat(crossings)
  const wear = points.map(() => 0)
  for (const at of busy) {
    const reach = settings.junctionReach / POINT_SPACING
    for (let i = Math.max(0, Math.ceil(at - reach)); i <= Math.min(points.length - 1, at + reach); i++) {
      wear[i] = Math.max(wear[i]!, settings.junction * (1 - Math.abs(i - at) / reach))
    }
  }
  const [wide, tight] = settings.bendRadius.map((radius) => 1 / radius) as [number, number]
  points.forEach((_, i) => (wear[i]! += settings.bend * MathUtils.smoothstep(curvatureAt(points, i), wide, tight) + roadStateAt(track, i, 'paint')))
  return (i, offset) => {
    const across = ((offset / carriageways[i]! + 0.5) * lanes[i]!) % 1
    const fromWheel = Math.abs(Math.abs(across - 0.5) - 0.25)
    return wear[i]! + settings.wheels * (1 - MathUtils.smoothstep(fromWheel, 0.06, 0.16))
  }
}

import { BufferGeometry, Float32BufferAttribute, Int8BufferAttribute, MathUtils } from 'three'
import { roadStateAt, roadStateBytes } from '../roadStates'
import { POINT_SPACING, type Track } from '../track'
import { ROAD_ATTRIBUTE, STATE_ATTRIBUTE } from './surfaces'
import { rubberSettings } from './surfaceSettings'
import { curvatureAt } from './wear'

const { lerp, smoothstep } = MathUtils
const ABOVE = 0.024 // metres over the asphalt: over the lines
const FADE = 0.25 // share of a mark, at each end, where it gets fainter

/** Two black marks that a car left. */
export interface Skid {
  from: number
  to: number
  /** Metres to the right of the middle of the road, for the middle of the car, at each end. */
  start: number
  end: number
  strength: number
}

/** Where cars braked hard or slid: before the stops and the crossings, and in the bends. By chance, but the same each time. */
export function findSkids(track: Track, settings = rubberSettings): Skid[] {
  const { points, carriageways, lanes } = track
  let seed = (points.length * 7919) % 2147483647
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const skids: Skid[] = []
  /** `side`: of the lane, -1 on the left. */
  const add = (at: number, side: number, slides: number) => {
    const luck = random()
    const length = Math.round(lerp(...settings.length, random()) / POINT_SPACING)
    const [from, to] = [at - Math.floor(length / 2), at + Math.ceil(length / 2)]
    const start = (side * carriageways[at]!) / 4 + (random() - 0.5) * 0.6
    const strength = 0.45 + 0.55 * random()
    if (luck > roadStateAt(track, at, 'skids') || from < 0 || to >= points.length) return
    if (track.isUnder(from) || track.isUnder(at) || track.isUnder(to)) return
    const room = (i: number) => (lanes[i]! > 1 ? carriageways[i]! : 2 * track.halfWidths[i]!) / 2 - settings.between / 2 - settings.width
    const within = (offset: number, i: number) => Math.min(Math.max(0, room(i)), Math.max(-Math.max(0, room(i)), offset))
    skids.push({ from, to, start: within(start, from), end: within(start + slides, to), strength })
  }
  // Cars keep left: they go towards the end of the road on its left.
  for (const { at, facing } of track.stopLines) add(at - facing * 14, -facing, 0)
  for (const at of track.crossings) for (const side of [-1, 1]) add(at + side * 13, side, 0)
  const step = settings.every / POINT_SPACING
  for (let i = step; i < points.length - step; i += step) {
    const at = Math.round(i + (random() - 0.5) * step * 0.6)
    const tight = smoothstep(curvatureAt(points, at), 1 / settings.bend, 3 / settings.bend)
    const [side, way] = [random() < 0.5 ? -1 : 1, random() < 0.5 ? -1 : 1]
    if (random() < tight) add(at, side, way * settings.slides)
  }
  return skids
}

/** Some marks as ribbons on the road. */
export function createSkids(track: Track, skids: Skid[], settings = rubberSettings): BufferGeometry {
  const [positions, details, states, indices]: number[][] = [[], [], [], []]
  for (const { from, to, start, end, strength } of skids) {
    for (const wheel of [-1, 1]) {
      for (let i = from; i <= to; i++) {
        const share = (i - from) / (to - from)
        const middle = lerp(start, end, share * share) + (wheel * settings.between) / 2
        const faint = strength * smoothstep(Math.min(share, 1 - share), 0, FADE)
        for (const side of [-1, 1]) {
          positions!.push(...track.pointAt(i, middle + (side * settings.width) / 2, ABOVE))
          details!.push(faint, side, i * POINT_SPACING)
          states!.push(...roadStateBytes(track, i))
        }
        const corner = positions!.length / 3 - 2
        if (i > from) indices!.push(corner - 2, corner - 1, corner, corner - 1, corner + 1, corner)
      }
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions!, 3))
  geometry.setAttribute(ROAD_ATTRIBUTE, new Float32BufferAttribute(details!, 3))
  geometry.setAttribute(STATE_ATTRIBUTE, new Int8BufferAttribute(states!, 4, true))
  geometry.setIndex(indices!)
  geometry.computeVertexNormals()
  return geometry
}

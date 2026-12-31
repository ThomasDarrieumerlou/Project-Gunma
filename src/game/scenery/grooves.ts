import { BufferGeometry, Float32BufferAttribute, Int8BufferAttribute } from 'three'
import { grooves, placeOf } from '../melody'
import { roadStateBytes } from '../roadStates'
import { POINT_SPACING, type Mark, type Track } from '../track'
import { lateralOf } from './groundMarks'
import { ROAD_ATTRIBUTE, STATE_ATTRIBUTE } from './surfaces'

const ABOVE = 0.016 // metres over the asphalt: under the lines
const DARK = 0.6 // of a mark of rubber: the grooves are in their own shadow
const MARGIN = 0.3 // metres left on each side of the lane

/** The grooves of a lane of the road that sings, a dark band for each note, for the material of the rubber. */
export function createGrooves(track: Track, mark: Mark): BufferGeometry {
  const [positions, details, states, indices]: number[][] = [[], [], [], []]
  const middle = lateralOf(track, mark)
  const half = track.carriageways[mark.at]! / track.lanes[mark.at]! / 2 - MARGIN
  for (const { from, to } of grooves) {
    const [start, end] = [placeOf(mark, from), placeOf(mark, to)].sort((a, b) => a - b) as [number, number]
    if (start < 0 || end > track.points.length - 1) continue
    const rows = [start, ...Array.from({ length: Math.ceil(end) - Math.floor(start) - 1 }, (_, k) => Math.floor(start) + 1 + k), end]
    rows.forEach((spot, row) => {
      const i = Math.min(track.points.length - 2, Math.floor(spot))
      for (const side of [-1, 1]) {
        const [a, b] = [track.pointAt(i, middle + side * half, ABOVE), track.pointAt(i + 1, middle + side * half, ABOVE)]
        positions!.push(...a.map((value, axis) => value + (b[axis]! - value) * (spot - i)))
        details!.push(DARK, side, spot * POINT_SPACING)
        states!.push(...roadStateBytes(track, i))
      }
      const corner = positions!.length / 3 - 2
      if (row) indices!.push(corner - 2, corner - 1, corner, corner - 1, corner + 1, corner)
    })
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions!, 3))
  geometry.setAttribute(ROAD_ATTRIBUTE, new Float32BufferAttribute(details!, 3))
  geometry.setAttribute(STATE_ATTRIBUTE, new Int8BufferAttribute(states!, 4, true))
  geometry.setIndex(indices!)
  geometry.computeVertexNormals()
  return geometry
}

import { Pavement } from './pavement'
import { Track, type RoadData, type RoadPosition } from './track'

const CLEARANCE = 0.1 // room needed between a car and the side of its road
const LINK_REACH = 60 // road points around a junction where the other road is considered

/** Metres left before the closest side of the road. */
const roomAt = ({ lateral, left, right }: RoadPosition) => Math.min(left + lateral, right - lateral)

/** The higher, the better a road fits a position. */
function fit(position: RoadPosition): number {
  if (position.past > 0) return -100 - position.past
  return roomAt(position) - (position.onGrass ? 10 : 0)
}

/** All the roads of a map, joined at their junctions. The first one is the main road. */
export class RoadNetwork {
  readonly tracks: Track[]

  constructor(
    roads: RoadData[],
    private readonly pavement = new Pavement(),
  ) {
    if (!roads.length) throw new Error('A map needs at least one road')
    this.tracks = roads.map((road) => new Track(road))
  }

  get main(): Track {
    return this.tracks[0]!
  }

  /** The closest spot of any road. */
  nearest(x: number, z: number): RoadPosition {
    let best = { track: this.main, index: 0, distance: Infinity }
    for (const track of this.tracks) {
      track.points.forEach(([px, , pz], index) => {
        const distance = (px - x) ** 2 + (pz - z) ** 2
        if (distance < best.distance) best = { track, index, distance }
      })
    }
    return this.withPavement(best.track.locate(x, z, best.index), x, z)
  }

  /** Follows a car from its last position. It only changes road at a junction, when the other road fits better. */
  locate(x: number, z: number, from: RoadPosition, halfWidth: number): RoadPosition {
    let best = from.track.locate(x, z, from.index)
    if (fit(best) >= halfWidth + CLEARANCE) return this.withPavement(best, x, z)
    for (const link of from.track.links) {
      const other = this.tracks[link.road]
      if (!other || Math.abs(link.at - best.index) > LINK_REACH) continue
      const there = other.locate(x, z, link.index, LINK_REACH)
      if (fit(there) > fit(best)) best = there
    }
    return this.withPavement(best, x, z)
  }

  /** Beside the road, a corner or a car park is as good as the road. */
  private withPavement(position: RoadPosition, x: number, z: number): RoadPosition {
    const ground = position.isBeside ? this.pavement.groundAt(x, z) : null
    if (!ground) return position
    const { dirX, dirZ } = position
    const { height, east, south } = ground
    return { ...position, onGrass: false, height, slope: east * dirX + south * dirZ, bank: south * dirX - east * dirZ }
  }
}

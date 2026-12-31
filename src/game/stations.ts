// The petrol stations: where they are, and where a car stands in them.
import { Matrix4, Vector3 } from 'three'
import type { Pavement } from './pavement'
import type { Parking } from './track'

const LANE = 2.1 // metres from the front of the plot to the middle of the first lane

export interface Station {
  name: string
  /** Metres along the road, and away from it. */
  width: number
  depth: number
  /** From the plot to the world: x along the front, z towards the road, the origin in the middle. */
  frame: Matrix4
  /** World position of a spot of the plot, on its ground. */
  spot: (x: number, z: number) => Vector3
}

/** The outline of a station starts with its front, along the road. */
export function findStations(parkings: Parking[], pavement: Pavement): Station[] {
  return parkings.filter(({ isStation }) => isStation).map(({ name, outline }) => {
    const [a, b, c, d] = outline.map(([x, z]) => new Vector3(x, 0, z)) as [Vector3, Vector3, Vector3, Vector3]
    const middle = (p: Vector3, q: Vector3) => p.clone().add(q).divideScalar(2)
    const [front, back] = [middle(a, b), middle(c, d)]
    const [up, towards] = [new Vector3(0, 1, 0), front.clone().sub(back).normalize()]
    const centre = middle(front, back)
    centre.y = pavement.groundAt(centre.x, centre.z)?.height ?? 0
    const frame = new Matrix4().makeBasis(up.clone().cross(towards), up, towards).setPosition(centre)
    const spot = (x: number, z: number) => {
      const at = new Vector3(x, 0, z).applyMatrix4(frame)
      at.y = pavement.groundAt(at.x, at.z)?.height ?? centre.y
      return at
    }
    return { name: name ?? 'Station-service', width: a.distanceTo(b), depth: front.distanceTo(back), frame, spot }
  })
}

/** The one a spot is in, if any. */
export const stationAt = (stations: Station[], position: Vector3): Station | null =>
  stations.find(({ frame, width, depth }) => {
    const { x, y, z } = position.clone().applyMatrix4(frame.clone().invert())
    return Math.abs(x) < width / 2 && Math.abs(z) < depth / 2 && Math.abs(y) < 3
  }) ?? null

/** Where a car stands to be worked on: in the first lane, along the road, the way it was facing. */
export function bayOf({ frame, depth, spot }: Station, heading: number): { at: Vector3; heading: number; towardsRoad: Vector3 } {
  const [along, , towardsRoad] = [new Vector3(), new Vector3(), new Vector3()]
  frame.extractBasis(along, new Vector3(), towardsRoad)
  if (-Math.sin(heading) * along.x - Math.cos(heading) * along.z < 0) along.negate()
  return { at: spot(0, depth / 2 - LANE), heading: Math.atan2(-along.x, -along.z), towardsRoad }
}

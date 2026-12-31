// The corners of the junctions: where the edges of two roads cross, and the arc that rounds them.
import { CORNER } from '../../src/game/roadStandards.ts'
import { POINT_SPACING } from '../../src/game/track.ts'
import { roundCorners } from './field.mjs'

const APART = 60 // points between two parts of the same road that can meet
const LOOK = 5 / POINT_SPACING // how far the direction of an edge is read
const SAME = 2 // metres between two finds of the same corner
const FLAT = (150 * Math.PI) / 180 // hardly a corner

export const isOtherRoad = (road, index) => (r, i) => r !== road || Math.abs(i - index) > APART

const edgePoint = ({ line, rights }, edges, index, side) => {
  const offset = side * (side < 0 ? edges.left : edges.right)[index]
  return { x: line[index].x + rights[index].x * offset, z: line[index].z + rights[index].z * offset }
}

/** Every corner between two roads: { x, z, angle, isWide }. `angle` is between the two edges, in radians. */
function findCorners(roads, edges, near) {
  const corners = []
  roads.forEach((data, road) => {
    for (const side of [-1, 1]) {
      const covering = data.line.map((_, i) => {
        const { x, z } = edgePoint(data, edges[road], i, side)
        return near(x, z, 1, isOtherRoad(road, i)).find(({ distance }) => distance < 0) ?? null
      })
      covering.forEach((other, i) => {
        for (const way of [-1, 1]) {
          const out = i + way
          if (!other || out < 0 || out >= covering.length || covering[out]) continue
          const [a, b] = [edgePoint(data, edges[road], i, side), edgePoint(data, edges[road], out, side)]
          const corner = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }
          if (corners.some((c) => Math.hypot(c.x - corner.x, c.z - corner.z) < SAME)) continue
          // The edge of the other road, on the side of the corner, going away from this one.
          const spot = near(corner.x, corner.z, 2, (r, k) => r === other.road && isOtherRoad(road, i)(r, k))[0]
          if (!spot) continue
          const theirs = roads[other.road]
          const theirSide = spot.lateral < 0 ? -1 : 1
          const away = [-1, 1]
            .map((direction) => spot.index + direction * LOOK)
            .filter((k) => k >= 0 && k < theirs.line.length)
            .map((k) => edgePoint(theirs, edges[other.road], k, theirSide))
            .map((p) => ({ p, gap: near(p.x, p.z, 12, (r, k) => r === road && Math.abs(k - i) < APART)[0]?.distance ?? 12 }))
            .sort((p, q) => q.gap - p.gap)[0]
          if (!away || away.gap < 0.3) continue
          const mine = edgePoint(data, edges[road], Math.min(covering.length - 1, Math.max(0, i + way * LOOK)), side)
          const direction = (p) => Math.atan2(p.z - corner.z, p.x - corner.x)
          const turn = direction(mine) - direction(away.p)
          const angle = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)))
          corners.push({ ...corner, angle, isWide: data.lanes[i] > 1 && theirs.lanes[spot.index] > 1 })
        }
      })
    }
  })
  return corners.filter(({ angle }) => angle < FLAT)
}

/**
 * Rounds every corner. Gives, for each: { x, z, radius, reach, distance, line }: the surface around it, and the same
 * for the space between the edge lines. A sharp junction gets a small arc: a large one would pave the whole wedge.
 */
export function roundJunctions(roads, edges, fields, isBuilt) {
  return findCorners(roads, edges, fields.surface).map((corner) => {
    const half = Math.tan(corner.angle / 2)
    let radius = Math.max(CORNER.least, Math.min(corner.isWide ? CORNER.wide : CORNER.narrow, CORNER.length * half))
    for (;;) {
      const plain = (near) => (x, z) => near(x, z, radius + 2)[0]?.distance ?? radius + 2
      const reach = radius / half + 1.5
      const surface = roundCorners(plain(fields.surface), radius, corner, reach)
      const isFree = !spots(corner, reach).some(({ x, z }) => surface(x, z) < 0 && isBuilt(x, z) && plain(fields.surface)(x, z) > 0)
      if (isFree || radius <= CORNER.least) {
        const inside = (distance) => (x, z) => Math.max(distance(x, z), Math.hypot(x - corner.x, z - corner.z) - reach)
        // The line turns inside the edge, on a slightly larger arc.
        const shoulder = 0.7
        const line = roundCorners(plain(fields.lines), radius + shoulder, corner, reach + 3)
        return { ...corner, radius, reach, distance: inside(surface), line, lineReach: (radius + shoulder) / half + 3 }
      }
      radius = Math.max(CORNER.least, radius / 2)
    }
  })
}

const spots = ({ x, z }, reach) => {
  const list = []
  for (let dx = -reach; dx <= reach; dx++) for (let dz = -reach; dz <= reach; dz++) if (Math.hypot(dx, dz) < reach) list.push({ x: x + dx, z: z + dz })
  return list
}

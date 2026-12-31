// Shapes as distances: negative inside, positive outside, in metres. Makes it easy to join and round them.
import { POINT_SPACING } from '../../src/game/track.ts'

const CELL = 8
const REACH = 24 // roads further than that do not count
/** Square of a spot, as a single number: much faster to look up than a text. */
const cellOf = (col, row) => col * 2 ** 24 + row
const LEVEL = 3 // metres up or down: another road passing over or under

/**
 * Reads the roads around a spot. `edges` gives { left, right } for each road.
 * The answer has the closest place of each road, closest first: { road, index, along, lateral, distance, height }.
 */
export function createRoadField(roads, edges) {
  const cells = new Map()
  const widest = edges.map(({ left, right }) => left.map((l, i) => Math.max(l, right[i])))
  roads.forEach(({ line }, road) =>
    line.slice(1).forEach((p, index) => {
      const key = cellOf(Math.floor(p.x / CELL), Math.floor(p.z / CELL))
      if (!cells.has(key)) cells.set(key, [])
      cells.get(key).push({ road, index })
    }),
  )
  return function near(x, z, reach = REACH, accept = () => true) {
    const best = new Map()
    const span = Math.ceil((reach + 12) / CELL)
    const [col, row] = [Math.floor(x / CELL), Math.floor(z / CELL)]
    for (let c = col - span; c <= col + span; c++) {
      for (let r = row - span; r <= row + span; r++) {
        for (const { road, index } of cells.get(cellOf(c, r)) ?? []) {
          const { line } = roads[road]
          const [a, b] = [line[index], line[index + 1]]
          const known = best.get(road)?.distance ?? reach
          const far = Math.max(0, known + POINT_SPACING * 1.5 + widest[road][index] + 0.5)
          if ((x - a.x) ** 2 + (z - a.z) ** 2 > far * far) continue
          if (!accept(road, index)) continue
          const [dx, dz] = [b.x - a.x, b.z - a.z]
          const size = Math.hypot(dx, dz)
          const reached = ((x - a.x) * dx + (z - a.z) * dz) / size
          const along = Math.min(1, Math.max(0, reached / size))
          const lateral = (-(x - a.x) * dz + (z - a.z) * dx) / size
          const side = edges[road][lateral < 0 ? 'left' : 'right']
          const edge = side[index] + (side[index + 1] - side[index]) * along
          const past = index === 0 && reached < 0 ? -reached : index === line.length - 2 && reached > size ? reached - size : 0
          const out = Math.hypot(x - a.x - dx * along, z - a.z - dz * along) - edge
          const distance = past ? Math.hypot(past, Math.max(0, Math.abs(lateral) - edge)) : out
          if (distance < known) best.set(road, { road, index, along, lateral, distance, edge })
        }
      }
    }
    return [...best.values()]
      .map((spot) => {
        const { line, banks } = roads[spot.road]
        const mix = (from, to) => from + (to - from) * spot.along
        const bank = mix(banks[spot.index], banks[spot.index + 1])
        const across = Math.min(spot.edge, Math.max(-spot.edge, spot.lateral))
        return { ...spot, height: mix(line[spot.index].y, line[spot.index + 1].y) + across * bank }
      })
      .sort((a, b) => a.distance - b.distance)
      .filter(({ height }, _, [first]) => Math.abs(height - first.height) < LEVEL)
  }
}

function segmentDistance(x, z, a, b) {
  const [dx, dz] = [b.x - a.x, b.z - a.z]
  const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)))
  return Math.hypot(x - a.x - dx * t, z - a.z - dz * t)
}

export function polygonDistance(outline, x, z) {
  let [inside, distance] = [false, Infinity]
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length]
    if (a.z > z !== b.z > z && x < a.x + ((z - a.z) / (b.z - a.z)) * (b.x - a.x)) inside = !inside
    distance = Math.min(distance, segmentDistance(x, z, a, b))
  })
  return inside ? -distance : distance
}

export const pathDistance = (path, half, x, z) => path.slice(1).reduce((least, b, i) => Math.min(least, segmentDistance(x, z, path[i], b)), Infinity) - half

/**
 * Rounds the inner corners of a shape, and only them, with an arc of the given radius: grown by it, then shrunk back.
 * Gives a new distance, exact enough within `reach` of the centre.
 */
export function roundCorners(distance, radius, centre, reach) {
  const step = 0.5
  const count = Math.ceil((2 * (reach + 2 * radius + 2)) / step) + 1
  const origin = { x: centre.x - ((count - 1) * step) / 2, z: centre.z - ((count - 1) * step) / 2 }
  const values = new Float64Array(count * count)
  for (let r = 0; r < count; r++) for (let c = 0; c < count; c++) values[r * count + c] = distance(origin.x + c * step, origin.z + r * step) - radius
  const border = []
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      const a = values[r * count + c]
      for (const [dc, dr] of [[1, 0], [0, 1]]) {
        if (c + dc >= count || r + dr >= count) continue
        const b = values[(r + dr) * count + c + dc]
        if (a < 0 === b < 0) continue
        const t = a / (a - b)
        border.push([origin.x + (c + dc * t) * step, origin.z + (r + dr * t) * step])
      }
    }
  }
  return (x, z) => {
    const plain = distance(x, z)
    if (plain >= radius || plain < -1) return plain
    let least = Infinity
    for (const [bx, bz] of border) least = Math.min(least, (bx - x) ** 2 + (bz - z) ** 2)
    return Math.min(plain, radius - Math.sqrt(least))
  }
}

/** Corners of a grid square, in order around it. */
const AROUND = [[0, 0], [1, 0], [1, 1], [0, 1]]

/**
 * The part of a grid square where `values` (of its 4 corners) are negative, as a polygon, and the pieces of border in it.
 * Points are in squares from the first corner. The inside is on the right of the border, seen from above.
 */
export function cutSquare(values) {
  const polygon = []
  const crossings = []
  AROUND.forEach(([c, r], k) => {
    const [a, b] = [values[k], values[(k + 1) % 4]]
    if (a < 0) polygon.push([c, r])
    if (a < 0 === b < 0) return
    const [c2, r2] = AROUND[(k + 1) % 4]
    // Always from the same end: two squares then find the very same point.
    const [from, to, p, q] = c + r <= c2 + r2 ? [a, b, [c, r], [c2, r2]] : [b, a, [c2, r2], [c, r]]
    const t = from / (from - to)
    const point = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]
    polygon.push(point)
    crossings.push({ point, leaves: a < 0 })
  })
  const border = []
  crossings.forEach(({ point, leaves }, k) => {
    if (leaves) border.push([point, crossings[(k + 1) % crossings.length].point])
  })
  return { polygon, border }
}

const keyOf = ([x, z]) => `${Math.round(x * 1000)},${Math.round(z * 1000)}`

/** Joins pieces of border end to end. A closed one ends where it starts. */
export function chain(pieces) {
  const starts = new Map(pieces.map((piece) => [keyOf(piece[0]), piece]))
  const ends = new Set(pieces.map((piece) => keyOf(piece[1])))
  const chains = []
  const follow = (piece) => {
    const points = [piece[0]]
    while (piece) {
      starts.delete(keyOf(piece[0]))
      points.push(piece[1])
      piece = starts.get(keyOf(piece[1]))
    }
    chains.push(points)
  }
  for (const piece of pieces) if (!ends.has(keyOf(piece[0])) && starts.has(keyOf(piece[0]))) follow(piece)
  for (const piece of pieces) if (starts.has(keyOf(piece[0]))) follow(piece)
  return chains
}

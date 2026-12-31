// Bridges: where the ground really opens under the road, and what lies below.
import { pavedEdges, POINT_SPACING } from '../../src/game/track.ts'

const OPEN = 1 // metres down to the ground from which there is a way under the road
const OPEN_LOW = 0.25 // same for a mapped bridge just above the water
const LEVEL = 0.3 // without any map to confirm it, the road must be back on the ground this close...
const LEVEL_REACH = 4 / POINT_SPACING // ...after the opening
const COLUMNS = [-1, -0.5, 0, 0.5, 1] // from one edge to the other
const BESIDE = 1 // metres outside the edge where the ground is in the open
const ABUTMENT = 3 / POINT_SPACING // the lidar blurs the vertical ends of a bridge over this length
const HEADROOM = 0.05

const lerp = (a, b, t) => a + (b - a) * t

/** Reads the ground across the road. `isCovered`: the lidar sees the deck, so the ground is drawn between both sides. */
function createReader({ line, rights }, { left, right }, heightAt) {
  const at = (i, across) => heightAt(line[i].x + rights[i].x * across, line[i].z + rights[i].z * across)
  return async (i, isCovered) => {
    if (!isCovered) return Promise.all(COLUMNS.map((column) => at(i, column * (column < 0 ? left : right)[i])))
    const [a, b] = await Promise.all([at(i, -left[i] - BESIDE), at(i, right[i] + BESIDE)])
    return COLUMNS.map((column) => lerp(a, b, (column + 1) / 2))
  }
}

const surfaceAt = ({ line, banks }, { left, right }, i) => COLUMNS.map((column) => line[i].y + column * (column < 0 ? left : right)[i] * banks[i])

/**
 * Finds the opening in each stretch hidden from the lidar: [{ from, to, isCovered, reason }].
 * `road` has line, rights, banks, halfWidths, bays and sidewalks. A stretch has { from, to, isMapped, isOverStream }.
 * A buried pipe leaves no opening: the road simply lies on the ground there.
 */
export async function findBridges(road, stretches, heightAt) {
  const paved = pavedEdges(road)
  const read = createReader(road, paved, heightAt)
  const last = road.line.length - 1
  const depthsAt = async (i, isCovered) => {
    const surface = surfaceAt(road, paved, i)
    return (await read(i, isCovered)).map((ground, k) => surface[k] - ground)
  }
  const bridges = []
  for (const { from, to, isMapped, isOverStream } of stretches) {
    for (const isCovered of isMapped ? [false, true] : [false]) {
      const limit = isCovered ? OPEN_LOW : OPEN
      const depths = await Promise.all(Array.from({ length: to - from + 1 }, (_, k) => depthsAt(from + k, isCovered)))
      const centre = depths.map((columns) => columns[2])
      const deepest = centre.indexOf(Math.max(...centre))
      if (centre[deepest] <= limit) continue
      let [a, b] = [deepest, deepest]
      while (centre[a - 1] > limit) a--
      while (centre[b + 1] > limit) b++
      if (!isMapped && !isOverStream) {
        const ends = await Promise.all([from + a - LEVEL_REACH, from + b + LEVEL_REACH].map((i) => depthsAt(Math.min(last, Math.max(0, i)), false)))
        if (ends.some((columns) => Math.abs(columns[2]) > LEVEL)) break // a slope the road does not follow well
      }
      // A stream crossing at an angle opens one side before the other: at most as much as at 45 degrees.
      const skew = Math.round(Math.min(paved.left[from + a], paved.right[from + a]) / POINT_SPACING)
      const [first, end] = [a - skew, b + skew]
      while (a > first && depths[a - 1]?.some((depth) => depth > limit)) a--
      while (b < end && depths[b + 1]?.some((depth) => depth > limit)) b++
      bridges.push({
        from: Math.max(1, from + a - 1),
        to: Math.min(last - 1, from + b + 1),
        isCovered,
        reason: [isMapped && 'mapped', isOverStream && 'stream'].filter(Boolean).join(' + ') || 'relief only',
      })
      break
    }
  }
  return bridges
}

/**
 * Adds to each bridge its `thickness` and its `bed`: the height of the ground below, at five spots across for each point.
 * To run once the roads have their final height. Returns what is below a spot, or undefined away from any bridge.
 */
export async function measureBeds(roads, heightAt) {
  const cells = new Map()
  for (const road of roads) {
    const paved = pavedEdges(road)
    const read = createReader(road, paved, heightAt)
    for (const bridge of road.bridges) {
      const { from, to, isCovered } = bridge
      const surfaces = Array.from({ length: to - from + 1 }, (_, k) => surfaceAt(road, paved, from + k))
      const raw = await Promise.all(surfaces.map((_, k) => read(from + k, isCovered)))
      // The banks end on vertical walls, right at both ends of the bridge.
      const count = raw.length
      const reach = Math.min(ABUTMENT, (count - 1) >> 1)
      const bed = raw.map((columns, k) => {
        const inner = raw[Math.min(count - 1 - reach, Math.max(reach, k))]
        return columns.map((height, c) => Math.min(height, inner[c]))
      })
      const depth = Math.max(...bed.map((columns, k) => surfaces[k][2] - columns[2]))
      bridge.thickness = Math.min(depth / 2, 1.4, Math.max(0.4, ((to - from) * POINT_SPACING) / 18))
      bridge.bed = bed.map((columns, k) => columns.map((height, c) => Math.min(height, surfaces[k][c] - bridge.thickness - HEADROOM)))

      for (let i = from; i <= to; i++) {
        const [p, right] = [road.line[i], road.rights[i]]
        for (let across = -paved.left[i]; across <= paved.right[i]; across += 0.5) {
          const height = bedHeight(bridge, i, across / (across < 0 ? paved.left[i] : paved.right[i]))
          cells.set(`${Math.round(p.x + right.x * across)},${Math.round(p.z + right.z * across)}`, height)
        }
      }
    }
  }
  return (x, z) => cells.get(`${Math.round(x)},${Math.round(z)}`)
}

/** Height of the ground below a bridge. `share` goes from -1 on the left edge to 1 on the right one. */
export function bedHeight({ from, bed }, index, share) {
  const place = ((share + 1) / 2) * (COLUMNS.length - 1)
  const column = Math.min(COLUMNS.length - 2, Math.max(0, Math.floor(place)))
  return lerp(bed[index - from][column], bed[index - from][column + 1], place - column)
}

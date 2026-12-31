// The ground just beside the roads, read every metre: walls, banks and ditches too small for the terrain grid.
import { pavedEdges, POINT_SPACING, VERGE_STEPS } from '../../src/game/track.ts'
import { medianFilter } from './geometry.mjs'

const CELL = 16 // no closer road can be missed: widest half road plus the last step
const TOLERANCE = 0.4

/** Adds `verges` to each road: at each point and side, metres above the edge at each step, up to where another road or `isPaved(x, z)` begins. */
export async function measureVerges(roads, heightAt, isPaved = () => false) {
  const cells = new Map()
  const outer = roads.map(pavedEdges)
  roads.forEach(({ line, rights, tunnels }, road) =>
    line.forEach((p, i) => {
      if (tunnels.some(({ from, to }) => i > from && i < to)) return
      const key = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`
      if (!cells.has(key)) cells.set(key, [])
      cells.get(key).push({ p, right: rights[i], left: outer[road].left[i], far: outer[road].right[i] })
    }),
  )
  const isCloserToAnother = (x, z, distance) => {
    const [col, row] = [Math.floor(x / CELL), Math.floor(z / CELL)]
    for (let c = col - 1; c <= col + 1; c++) {
      for (let r = row - 1; r <= row + 1; r++) {
        for (const { p, right, left, far } of cells.get(`${c},${r}`) ?? []) {
          const [dx, dz] = [x - p.x, z - p.z]
          if (Math.hypot(dx, dz) - (dx * right.x + dz * right.z < 0 ? left : far) < distance - TOLERANCE) return true
        }
      }
    }
    return false
  }

  for (const [road, { line, rights, banks }] of roads.entries()) {
    const read = async (side, sign) => {
      const starts = outer[road][side]
      const heights = await Promise.all(VERGE_STEPS.slice(0, -1).map(async (step) => {
        const raw = await Promise.all(line.map(async (p, i) => {
          const across = sign * (starts[i] + step)
          return (await heightAt(p.x + rights[i].x * across, p.z + rights[i].z * across)) - p.y - sign * starts[i] * banks[i]
        }))
        return medianFilter(raw, 1 / POINT_SPACING)
      }))
      return line.map((p, i) => {
        const count = VERGE_STEPS.findIndex((step) => {
          const across = sign * (starts[i] + step)
          const spot = [p.x + rights[i].x * across, p.z + rights[i].z * across]
          return isPaved(...spot) || isCloserToAnother(...spot, step)
        })
        // The strip ends on the terrain at the step after the last height.
        return heights.slice(0, count < 0 ? undefined : Math.max(0, count - 1)).map((values) => values[i])
      })
    }
    roads[road].verges = { left: await read('left', -1), right: await read('right', 1) }
  }
}

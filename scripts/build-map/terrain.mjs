// Samples the ground around the roads, keeps it below everything drawn on it and finds the lakes.
import { BLOCK, COARSE } from '../../src/game/blocks.ts'
import { triangleHeight } from '../../src/game/ground.ts'
import { pavedEdges, VERGE_STEPS } from '../../src/game/track.ts'
import { bedHeight } from './bridges.mjs'
import { tunnelArch } from '../../src/game/tunnel.ts'

const CELL = 4 // grid spacing
const MARGIN = 1100 // ground kept around the roads: as far as it is seen from them
const ROAD_CLEARANCE = 0.05 // the ground passes just under the road, so that the two never mix
const VERGE_CLEARANCE = 0.03
const STREAM_DEPTH = 0.2

const FINE = 400 // metres from a road: further, the ground is only a distant view
const SIGHT = 1100 // metres from a road: further, it is never seen and one height out of COARSE both ways is enough

const SHORE = 60 // the outline of a lake can be this far from its real shore
const SMALLEST_LAKE = 100 // grid points
const FLAT = 0.02
const LAKE_DEPTH = 1.5
const MOSTLY = 0.9 // share of a lake that is flat in a good survey
const BANK = 0.15 // the shore is at least this far above the water

/**
 * Flattens the lakes. Their outline only tells where to look: the relief is exactly flat on water,
 * which gives the shore within one grid square. Some surveys miss the water, and put it metres too high: the outline is
 * the shore then. Returns { level, rows: [row, from, to] } per lake.
 */
export function findWater(lakes, ground, { cols, rows, originX, originZ }) {
  return lakes.map((pieces) => {
    const points = pieces.flat()
    const isIn = (x, z) => pieces.reduce((odd, piece) => {
      for (let i = 1; i < piece.length; i++) {
        const [a, b] = [piece[i - 1], piece[i]]
        if (a.z > z !== b.z > z && x < a.x + ((z - a.z) / (b.z - a.z)) * (b.x - a.x)) odd = !odd
      }
      return odd
    }, false)
    const clamp = (value, max) => Math.min(max, Math.max(0, value))
    const range = (values, origin, max) => [
      clamp(Math.floor((Math.min(...values) - SHORE - origin) / CELL), max),
      clamp(Math.ceil((Math.max(...values) + SHORE - origin) / CELL), max),
    ]
    const [c0, c1] = range(points.map((p) => p.x), originX, cols - 1)
    const [r0, r1] = range(points.map((p) => p.z), originZ, rows - 1)
    const inside = []
    for (let r = r0; r <= r1; r += 4) {
      for (let c = c0; c <= c1; c += 4) if (isIn(originX + c * CELL, originZ + r * CELL)) inside.push(ground[r * cols + c])
    }
    if (!inside.length) return null
    const middle = inside.sort((a, b) => a - b)[inside.length >> 1]
    const isFlat = inside.filter((height) => Math.abs(height - middle) < FLAT).length > MOSTLY * inside.length
    // No higher than the low parts of its shore.
    const shore = points.filter(({ x, z }) => x > originX && z > originZ && x < originX + (cols - 1) * CELL && z < originZ + (rows - 1) * CELL)
      .map(({ x, z }) => ground[Math.round((z - originZ) / CELL) * cols + Math.round((x - originX) / CELL)]).sort((a, b) => a - b)
    const level = isFlat ? middle : Math.min(middle, shore[Math.floor(shore.length / 10)] ?? middle)
    const wet = new Set()
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) if (isFlat ? Math.abs(ground[r * cols + c] - level) < FLAT : isIn(originX + c * CELL, originZ + r * CELL)) wet.add(r * cols + c)
    }
    if (wet.size < SMALLEST_LAKE) return null
    const strips = []
    for (let r = Math.max(0, r0 - 1); r < r1; r++) {
      let from = -1
      for (let c = Math.max(0, c0 - 1); c <= c1; c++) {
        const i = r * cols + c
        const isWet = c < c1 && [i, i + 1, i + cols, i + cols + 1].some((k) => wet.has(k))
        if (isWet && from < 0) from = c
        if (!isWet && from >= 0) {
          strips.push([r, from, c])
          from = -1
        }
      }
    }
    for (const [r, from, to] of strips) {
      for (let c = from; c <= to; c++) {
        for (const i of [r * cols + c, (r + 1) * cols + c]) if (!wet.has(i)) ground[i] = Math.max(ground[i], level + BANK)
      }
    }
    for (const i of wet) ground[i] = level - LAKE_DEPTH
    return { level, strips }
  }).filter(Boolean)
}

/** Highest the ground can be under a road and its verges, as [x, z, height]. Inside a tunnel the hill stays as it is. */
function roadLimits(road) {
  const { left, right } = pavedEdges(road)
  return road.line.flatMap((p, index) => {
    if (road.tunnels.some(({ from, to }) => index > from && index < to)) return []
    const across = road.rights[index]
    const at = (offset, height) => [p.x + across.x * offset, p.z + across.z * offset, height]
    const limits = []
    const bridge = road.bridges.find(({ from, to }) => index >= from && index <= to)
    const surface = (offset) =>
      bridge ? bedHeight(bridge, index, offset / (offset < 0 ? left[index] : right[index])) : p.y + offset * road.banks[index]
    for (let offset = -left[index]; offset <= right[index]; offset += 0.5) {
      limits.push(at(offset, surface(offset) - ROAD_CLEARANCE))
    }
    limits.push(at(right[index], surface(right[index]) - ROAD_CLEARANCE))
    for (const [sign, start, heights] of [[-1, left[index], road.verges.left[index]], [1, right[index], road.verges.right[index]]]) {
      const edge = p.y + sign * start * road.banks[index] - VERGE_CLEARANCE
      heights.forEach((height, k) => {
        const [before, step] = [k ? heights[k - 1] : surface(sign * start) - edge - VERGE_CLEARANCE, VERGE_STEPS[k]]
        const middle = (step + (VERGE_STEPS[k - 1] ?? 0)) / 2
        limits.push(at(sign * (start + middle), edge + (before + height) / 2), at(sign * (start + step), edge + height))
      })
    }
    return limits
  })
}

/** The corners of the grid triangle around a spot, given in squares, and the share of each in the height there. */
function cornerShares(u, v, cols) {
  const i = Math.floor(v) * cols + Math.floor(u)
  const [a, b] = [u % 1, v % 1]
  return a + b <= 1
    ? [[i, 1 - a - b], [i + 1, a], [i + cols, b]]
    : [[i + cols + 1, a + b - 1], [i + cols, 1 - a], [i + 1, 1 - b]]
}

/**
 * Lowering one limit after the other digs more than all of them need: ditches that do not exist, beside the roads and the
 * car parks. Brings each point back up, to its natural height at most, as far as the limits { limit, shares } around allow.
 */
export function raiseBack(ground, natural, limits) {
  const around = new Map()
  for (const entry of limits) {
    for (const [k, share] of entry.shares) {
      if (share < 1e-6 || natural[k] - ground[k] < 0.01) continue
      if (!around.has(k)) around.set(k, [])
      around.get(k).push({ entry, share })
    }
  }
  // First halfway: the first point must not take all the room of its neighbours.
  for (const part of [0.5, 0.5, 1]) {
    for (const [k, list] of around) {
      let room = natural[k] - ground[k]
      for (const { entry, share } of list) {
        const height = entry.shares.reduce((sum, [j, s]) => sum + ground[j] * s, 0)
        room = Math.min(room, (entry.limit - height) / share)
      }
      if (room > 0) ground[k] += room * part
    }
  }
}

const streamLimits = (strip) =>
  strip.flatMap(([ax, az, bx, bz, height]) => [0, 0.5, 1].map((t) => [ax + (bx - ax) * t, az + (bz - az) * t, height - STREAM_DEPTH]))

/** Tells whether a spot may be within `FINE` metres of a road. */
function createFineTest(roads) {
  const cells = new Set()
  const cellOf = (value) => Math.floor(value / FINE)
  for (const p of roads.flatMap((road) => road.line)) {
    for (const dx of [-FINE, 0, FINE]) for (const dz of [-FINE, 0, FINE]) cells.add(cellOf(p.x + dx) * 65536 + cellOf(p.z + dz))
  }
  return (x, z) => cells.has(cellOf(x) * 65536 + cellOf(z))
}

/** Numbers of the blocks of the grid within sight of a road, line after line. */
export function findBlocks(roads, { cols, rows, originX, originZ }) {
  const [across, down, size] = [Math.ceil(cols / BLOCK), Math.ceil(rows / BLOCK), BLOCK * CELL]
  const seen = new Set()
  for (const p of roads.flatMap(({ line }) => line.filter((_, i) => i % 20 === 0 || i === line.length - 1))) {
    const [x, z] = [p.x - originX, p.z - originZ]
    for (let row = Math.max(0, Math.floor((z - SIGHT) / size)); row <= Math.min(down - 1, (z + SIGHT) / size); row++) {
      for (let col = Math.max(0, Math.floor((x - SIGHT) / size)); col <= Math.min(across - 1, (x + SIGHT) / size); col++) {
        if (Math.hypot(Math.max(col * size - x, 0, x - (col + 1) * size), Math.max(row * size - z, 0, z - (row + 1) * size)) < SIGHT) seen.add(row * across + col)
      }
    }
  }
  return [...seen].sort((a, b) => a - b)
}

/** Between the heights measured out of sight of the roads, straight lines. */
function fillCoarse(ground, cols, rows, isKept) {
  const at = (col, row) => ground[Math.min(rows - 1, row) * cols + Math.min(cols - 1, col)]
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const [c, r] = [col % COARSE, row % COARSE]
      if (!(c || r) || isKept(col, row)) continue
      const [left, top, u, v] = [col - c, row - r, c / COARSE, r / COARSE]
      // Past the last measured line, the same as on it.
      const [right, bottom] = [left + COARSE < cols ? left + COARSE : left, top + COARSE < rows ? top + COARSE : top]
      ground[row * cols + col] = (at(left, top) * (1 - u) + at(right, top) * u) * (1 - v) + (at(left, bottom) * (1 - u) + at(right, bottom) * u) * v
    }
  }
}

/** `farHeightAt` reads the ground away from the roads, from a lighter survey. */
export async function buildTerrain(roads, { lakes, streams, paved = [] }, heightAt, farHeightAt = heightAt) {
  const extent = (values) => values.reduce(([min, max], v) => [Math.min(min, v), Math.max(max, v)], [Infinity, -Infinity])
  const all = roads.flatMap((road) => road.line)
  const [minX, maxX] = extent(all.map((p) => p.x))
  const [minZ, maxZ] = extent(all.map((p) => p.z))
  const originX = Math.floor(minX - MARGIN)
  const originZ = Math.floor(minZ - MARGIN)
  const cols = Math.ceil((maxX + MARGIN - originX) / CELL) + 1
  const rows = Math.ceil((maxZ + MARGIN - originZ) / CELL) + 1

  const isFine = createFineTest(roads)
  const across = Math.ceil(cols / BLOCK)
  const blocks = findBlocks(roads, { cols, rows, originX, originZ })
  const kept = new Set(blocks)
  const isKept = (col, row) => kept.has((row >> 8) * across + (col >> 8))
  const ground = new Float32Array(cols * rows)
  for (let row = 0; row < rows; row++) {
    await Promise.all(
      Array.from({ length: cols }, async (_, col) => {
        if ((col % COARSE || row % COARSE) && !isKept(col, row)) return
        const [x, z] = [originX + col * CELL, originZ + row * CELL]
        ground[row * cols + col] = await (isFine(x, z) ? heightAt : farHeightAt)(x, z)
      }),
    )
  }
  fillCoarse(ground, cols, rows, isKept)

  const water = findWater(lakes, ground, { cols, rows, originX, originZ })

  // The grid is too coarse for what is drawn on it: lower the ground wherever it would show through.
  // Lowering never breaks a limit already met, so only the others are looked at again.
  const natural = ground.slice()
  const everyLimit = [...roads.flatMap(roadLimits), ...streams.flatMap(streamLimits), ...paved]
  let limits = everyLimit
  for (let pass = 0; pass < 60 && limits.length; pass++) {
    limits = limits.filter(([x, z, limit]) => {
      const [u, v] = [(x - originX) / CELL, (z - originZ) / CELL]
      // Share of each corner of the triangle in that height: the closest ones go down the most.
      const shares = cornerShares(u, v, cols)
      const excess = shares.reduce((sum, [k, share]) => sum + ground[k] * share, 0) - limit
      if (excess <= 0.005) return false
      const total = shares.reduce((sum, [, share]) => sum + share ** 2, 0)
      for (const [k, share] of shares) ground[k] -= (excess * share) / total
      return true
    })
  }

  // Only where something was lowered: there are millions of limits.
  raiseBack(ground, natural, everyLimit.flatMap(([x, z, limit]) => {
    const shares = cornerShares((x - originX) / CELL, (z - originZ) / CELL, cols)
    return shares.some(([k]) => natural[k] - ground[k] >= 0.01) ? [{ limit, shares }] : []
  }))

  // Ground squares that would cut through the inside of a tunnel are left out.
  const holes = new Set()
  for (const { line, halfWidths, from, to, clearance } of roads.flatMap((road) => road.tunnels.map((t) => ({ ...road, ...t })))) {
    for (let index = from; index <= to; index++) {
      const p = line[index]
      const arch = tunnelArch(halfWidths[index], clearance)
      const near = Math.ceil(arch.halfWidth / CELL) + 1
      const col = Math.floor((p.x - originX) / CELL)
      const row = Math.floor((p.z - originZ) / CELL)
      for (let r = row - near; r <= row + near; r++) {
        for (let c = col - near; c <= col + near; c++) {
          const dx = originX + (c + 0.5) * CELL - p.x
          const dz = originZ + (r + 0.5) * CELL - p.z
          if (Math.hypot(dx, dz) > arch.halfWidth + CELL * Math.SQRT1_2) continue
          const i = r * cols + c
          const corners = [ground[i], ground[i + 1], ground[i + cols], ground[i + cols + 1]]
          if (Math.min(...corners) < p.y + arch.crown + 0.3 && Math.max(...corners) > p.y - 0.2) holes.add(i)
        }
      }
    }
  }

  const minY = ground.reduce((a, b) => Math.min(a, b))
  const maxY = ground.reduce((a, b) => Math.max(a, b))
  const scaleY = (maxY - minY) / 65535
  // Rounded down: a step is 3 cm on a map 1,500 m high, and the ground must not come through a road.
  const heights = Uint16Array.from(ground, (y) => Math.floor((y - minY) / scaleY))
  const heightOn = (x, z) => {
    const [u, v] = [(x - originX) / CELL, (z - originZ) / CELL]
    const i = Math.floor(v) * cols + Math.floor(u)
    return triangleHeight(ground[i], ground[i + 1], ground[i + cols], ground[i + cols + 1], u % 1, v % 1)
  }
  return { heights, water, heightOn, layout: { cols, rows, cell: CELL, originX, originZ, minY, scaleY, holes: [...holes], blocks } }
}

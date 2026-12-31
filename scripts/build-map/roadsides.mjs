// What lies along the roads: deduced from the shape of the ground, the bends, the houses and the lakes. No open data gives it.
import { POINT_SPACING } from '../../src/game/track.ts'
import { dropShort } from './geometry.mjs'
import { signedCurvature } from './rails.mjs'

const TOWN = 25 // metres from a road point to a house
const SHORE = 40 // metres to a lake
const SLOPE = 0.3 // metres up or down, 1.5 m away: leaves gather there, and no car stops
const FOOT = 0.35 // metres up, 1.5 m away: water runs down to the road
const TALL = 2 // metres of steep ground from which a net holds the stones
const BEND = 1 / 60 // outside of a bend, wheels keep the grass away
const AROUND_BAY = 8 / POINT_SPACING
const SHORTEST = 20 / POINT_SPACING // no soil, drain or wall changes for less
const CELL = 20

/** Tells whether one of these spots is within `reach` metres. */
function createNearTest(spots, reach) {
  const cells = new Map()
  for (const [x, z] of spots) {
    const key = `${Math.floor(x / reach)},${Math.floor(z / reach)}`
    if (!cells.has(key)) cells.set(key, [])
    cells.get(key).push([x, z])
  }
  return (x, z) => {
    const [col, row] = [Math.floor(x / reach), Math.floor(z / reach)]
    for (let c = col - 1; c <= col + 1; c++) {
      for (let r = row - 1; r <= row + 1; r++) if (cells.get(`${c},${r}`)?.some(([a, b]) => Math.hypot(a - x, b - z) < reach)) return true
    }
    return false
  }
}

const CROPS = new Set(['field', 'paddy', 'orchard'])

/** Houses and shores as spots. `water`: rows of grid squares, as in terrain.water. `vegetation`: a Vegetation of the game, if known. */
export function createSurroundings(outlines, water, { cell, originX, originZ }, vegetation = null) {
  const shores = water.flatMap(({ strips }) =>
    strips.flatMap(([row, from, to]) => {
      const spots = []
      for (let col = from; col < to; col += CELL / cell) spots.push([originX + col * cell, originZ + row * cell])
      return [...spots, [originX + to * cell, originZ + row * cell]]
    }),
  )
  return { isTown: createNearTest(outlines.flatMap((outline) => outline.map(({ x, z }) => [x, z])), TOWN), isShore: createNearTest(shores, SHORE), isCrop: (x, z) => CROPS.has(vegetation?.at(x, z)) }
}

/** Adds `roadsides` to a road: stretches that cover both sides. `fixes`: { from, to, side } and the `soil`, `drain`, `wall` or `rail` to put there. */
export function describeRoadsides({ line, verges, bays }, { isTown, isShore, isCrop }, fixes = []) {
  const towns = dropShort(line.map(({ x, z }) => isTown(x, z)), SHORTEST)
  return [-1, 1].flatMap((side) => {
    const heights = side < 0 ? verges.left : verges.right
    const rise = (i) => heights[i][1] ?? heights[i][0] ?? 0
    const isBay = new Set(bays.filter((bay) => bay.side === side).flatMap(({ from, widths }) =>
      Array.from({ length: widths.length + 2 * AROUND_BAY }, (_, k) => from - AROUND_BAY + k)))
    const soils = dropShort(line.map(({ x, z }, i) => {
      if (isBay.has(i) || towns[i]) return 'gravel'
      if (Math.abs(rise(i)) > SLOPE && !isCrop(x, z)) return 'leaves' // from the trees around
      if (-side * signedCurvature(line, i) > BEND || isShore(x, z)) return 'gravel'
      return 'grass'
    }), SHORTEST)
    const drains = dropShort(line.map((_, i) => (towns[i] ? 'covered' : rise(i) > FOOT ? 'gutter' : null)), SHORTEST)
    const walls = dropShort(line.map((_, i) => (towns[i] ? 'stone' : Math.max(0, ...heights[i].slice(0, 3)) > TALL ? 'net' : 'concrete')), SHORTEST)
    const at = line.map((_, i) => {
      const fix = fixes.findLast((f) => f.side === side && i >= f.from && i <= f.to)
      const { soil, drain, wall } = { soil: soils[i], drain: drains[i], wall: walls[i], ...fix }
      return { soil, drain, wall, isTown: towns[i] }
    })
    const stretches = []
    at.forEach((value, i) => {
      const last = stretches.at(-1)
      if (last && Object.keys(value).every((key) => last[key] === value[key])) last.to = i
      else stretches.push({ from: i, to: i, side, ...value })
    })
    return stretches
  })
}

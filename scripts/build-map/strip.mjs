// The official map can be metres away from the real road. The lidar shows the road as a flat strip: finds it.
import { POINT_SPACING } from '../../src/game/track.ts'
import { bridge, curvatures, smooth } from './geometry.mjs'

const REACH = 7 // furthest the strip can be from the map
const STEP = 0.5
const EVERY = 2 // road points between two readings
const FLAT = 0.03 // unevenness of a real road surface, in metres
const MAX_TILT = 0.12
const MAX_SLOPE = 0.2
const STAY = 0.012 // cost of a metre away from the map, in metres of unevenness
const TURN = 0.08 // cost of moving a metre sideways in a bend
const TURN_STRAIGHT = 1 // and on a straight: too low, the road starts to zigzag on flat ground
const STRAIGHT = 1 / 250 // sharpest curvature of a straight

/** Height gap to the best plane surface, 0 for a road. Squares: one edge on a wall is enough to stand out. */
function unevenness(heights) {
  const middle = (heights.length - 1) / 2
  const mean = heights.reduce((a, b) => a + b) / heights.length
  let [up, across] = [0, 0]
  heights.forEach((h, k) => {
    up += (k - middle) * STEP * (h - mean)
    across += ((k - middle) * STEP) ** 2
  })
  const tilt = Math.min(MAX_TILT, Math.max(-MAX_TILT, up / across))
  const gap = heights.reduce((sum, h, k) => sum + Math.min(1, (h - mean - tilt * (k - middle) * STEP) ** 2), 0)
  return Math.max(0, Math.sqrt(gap / heights.length) - FLAT)
}

/**
 * Metres to move each point to the right to be on the strip. It stays 0 wherever the map already fits.
 * `halfWidths` is the pavement there, `isHidden` tells where the lidar does not see the road, and `isCoarse` where its points are
 * too far apart to show it: the map is right.
 */
export async function findShifts({ line, rights, halfWidths, isHidden, isCoarse = [] }, heightAt) {
  const states = Math.round((2 * REACH) / STEP) + 1
  const shiftOf = (state) => state * STEP - REACH
  const spots = line.flatMap((_, i) => (i % EVERY === 0 ? [i] : []))

  const readings = await Promise.all(spots.map(async (i) => {
    if (isHidden[i]) return { costs: new Array(states).fill(0), heights: null }
    if (isCoarse[i]) return { costs: Array.from({ length: states }, (_, s) => STAY * Math.abs(shiftOf(s))), heights: null }
    const reach = Math.max(2, Math.round(halfWidths[i] / STEP))
    const across = await Promise.all(Array.from({ length: states + 2 * reach }, (_, k) => {
      const d = shiftOf(k - reach)
      return heightAt(line[i].x + rights[i].x * d, line[i].z + rights[i].z * d)
    }))
    return {
      costs: Array.from({ length: states }, (_, s) => unevenness(across.slice(s, s + 2 * reach + 1)) + STAY * Math.abs(shiftOf(s))),
      heights: across.slice(reach, reach + states),
    }
  }))

  const isStraight = curvatures(line, 20 / POINT_SPACING).map((curvature) => curvature < STRAIGHT)
  const turns = isStraight.map((straight) => (straight ? TURN_STRAIGHT : TURN))

  // The cheapest path along the road, moving one step sideways at most between two readings.
  const length = EVERY * POINT_SPACING
  const from = []
  let totals = readings[0].costs
  for (let r = 1; r < readings.length; r++) {
    const [before, now] = [readings[r - 1], readings[r]]
    const origins = []
    totals = now.costs.map((cost, s) => {
      let best = Infinity
      for (let p = Math.max(0, s - 1); p <= Math.min(states - 1, s + 1); p++) {
        const climb = before.heights && now.heights ? Math.abs(now.heights[s] - before.heights[p]) : 0
        const total = totals[p] + (p === s ? 0 : turns[spots[r]] * STEP) + Math.max(0, climb - MAX_SLOPE * length)
        if (total < best) [best, origins[s]] = [total, p]
      }
      return best + cost
    })
    from.push(origins)
  }
  let state = totals.indexOf(Math.min(...totals))
  const shifts = new Array(line.length).fill(NaN)
  for (let r = readings.length - 1; r >= 0; r--) {
    shifts[spots[r]] = shiftOf(state)
    if (r) state = from[r - 1][state]
  }
  // On a straight, spread the moves so far that nobody can see them.
  const known = bridge(shifts)
  const [short, long] = [smooth(known, 6 / POINT_SPACING), smooth(known, 25 / POINT_SPACING)]
  const share = smooth(isStraight.map(Number), 10 / POINT_SPACING)
  return known.map((_, i) => short[i] + (long[i] - short[i]) * share[i])
}

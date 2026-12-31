// The ground under the buildings. The survey takes them off and leaves a flat floor at the level of a roof, a terrace or a
// cellar, with a cliff around it. This one is worked out from the ground on every side instead.
import { isInside } from './buildings.mjs'

const REACH = 8 // metres around a building where a cliff can be the side of its floor
const CLIFF = 2 // rise per metre
const MARGIN = REACH + 3
const ROUNDS = 400
const AT_ONCE = 50_000
const OVERSHOOT = 1.85 // of each correction: far fewer rounds are needed

const keyOf = (x, z) => (x + 2 ** 25) * 2 ** 26 + z + 2 ** 25
const unkey = (key) => [Math.floor(key / 2 ** 26) - 2 ** 25, (key % 2 ** 26) - 2 ** 25]
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]]

/** Reads the ground every metre around the buildings, and gives a corrected `heightAt(x, z)`. */
export async function clearBuildings(buildings, heightAt) {
  const isUnder = new Set()
  const around = new Set()
  for (const { outline } of buildings) {
    const [xs, zs] = [outline.map((p) => p.x), outline.map((p) => p.z)]
    for (let x = Math.floor(Math.min(...xs)) - MARGIN; x <= Math.max(...xs) + MARGIN; x++) {
      for (let z = Math.floor(Math.min(...zs)) - MARGIN; z <= Math.max(...zs) + MARGIN; z++) {
        around.add(keyOf(x, z))
        if (isInside(outline, x, z)) isUnder.add(keyOf(x, z))
      }
    }
  }
  const spots = [...around]
  // Some at a time: a town is millions of spots.
  const heights = new Map()
  for (let from = 0; from < spots.length; from += AT_ONCE) {
    const some = spots.slice(from, from + AT_ONCE)
    const read = await Promise.all(some.map((key) => heightAt(...unkey(key))))
    some.forEach((key, i) => heights.set(key, read[i]))
  }

  // From each building outwards: up to the cliff around its floor, if there is one.
  const unknown = new Set(isUnder)
  const nearest = new Map([...isUnder].map((key) => [key, null]))
  let front = [...isUnder]
  for (let step = 0; step < REACH; step++) {
    const next = []
    for (const key of front) {
      const [x, z] = unkey(key)
      for (const [dx, dz] of SIDES) {
        const there = keyOf(x + dx, z + dz)
        if (nearest.has(there) || !heights.has(there)) continue
        nearest.set(there, key)
        next.push(there)
        if (Math.abs(heights.get(there) - heights.get(key)) < CLIFF) continue
        for (let at = there; at !== null && !isUnder.has(at); at = nearest.get(at)) unknown.add(at)
      }
    }
    front = next
  }

  // Like a cloth held by the ground around: each spot at the mean of its neighbours.
  const cells = [...unknown]
  const indexes = new Map(cells.map((key, i) => [key, i]))
  const known = [] // after the unknown ones
  const neighbours = Int32Array.from(cells.flatMap((key) => {
    const [x, z] = unkey(key)
    return SIDES.map(([dx, dz]) => {
      const there = keyOf(x + dx, z + dz)
      if (!heights.has(there)) return indexes.get(key)
      if (!indexes.has(there)) {
        indexes.set(there, cells.length + known.length)
        known.push(there)
      }
      return indexes.get(there)
    })
  }))
  const level = Float64Array.from([...cells, ...known].map((key) => heights.get(key)))
  for (let round = 0; round < ROUNDS; round++) {
    for (let i = 0; i < cells.length; i++) {
      const mean = (level[neighbours[4 * i]] + level[neighbours[4 * i + 1]] + level[neighbours[4 * i + 2]] + level[neighbours[4 * i + 3]]) / 4
      level[i] += (mean - level[i]) * OVERSHOOT
    }
  }
  cells.forEach((key, i) => heights.set(key, level[i]))

  return async (x, z) => {
    const [col, row] = [Math.floor(x), Math.floor(z)]
    const corners = [keyOf(col, row), keyOf(col + 1, row), keyOf(col, row + 1), keyOf(col + 1, row + 1)]
    if (!corners.some((key) => unknown.has(key)) || !corners.every((key) => heights.has(key))) return heightAt(x, z)
    const [u, v] = [x - col, z - row]
    const [a, b, c, d] = corners.map((key) => heights.get(key))
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v
  }
}

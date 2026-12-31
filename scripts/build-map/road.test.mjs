import { Vector3 } from 'three'
import { expect, it } from 'vitest'
import { findFalseLevels, findTraceMoves, limitSlope, measureRoad } from './road.mjs'

// A straight road going east, 7 m wide, that widens by 4 m on its right from 150 to 190 m.
const edge = (points) => points.slice(1).map((to, i) => [new Vector3(...points[i]), new Vector3(...to)])
const edges = [
  ...edge([[0, 0, -3.5], [400, 0, -3.5]]),
  ...edge([[0, 0, 3.5], [150, 0, 3.5], [151, 0, 7.5], [189, 0, 7.5], [190, 0, 3.5], [400, 0, 3.5]]),
]
const node = (x) => ({ x, lanes: 2, lanesAhead: 1, bridge: false, tunnel: null })
const measure = ({ junctions = [], stops = [], rails = [], fixes = [], ground = () => 0, kerbs = [], gutters = [], streams = [], isPrecise } = {}) =>
  measureRoad({ label: 'Test', route: [0, 100, 200, 300, 400].map(node), roadside: { junctions, stops, rails }, laneFixes: fixes }, {
    toMetres: ({ x, z = 0 }) => new Vector3(x, 0, z),
    heightAt: async (x, z) => 100 - x / 20 - ground(x, z),
    isPrecise,
    loadSegments: async () => ({ edges, kerbs, gutters, banks: [], streams }),
    isBuilt: () => false,
  })

it('finds a lay-by without moving the centre line towards it', async () => {
  const { line, bays, halfWidths, laneWidths } = await measure({ stops: [{ x: 170, z: 9, kind: 'bus-stop' }] })
  expect(Math.max(...line.map((p) => Math.abs(p.z)))).toBeLessThan(0.05)
  expect(bays).toMatchObject([{ side: 1, kind: 'bus-stop' }])
  expect(bays[0].from).toBeGreaterThan(135)
  expect(Math.max(...bays[0].widths)).toBeCloseTo(4, 1)
  expect(halfWidths[170]).toBeCloseTo(3.5, 1)
  expect(laneWidths[170]).toBe(3) // 2 x 3 m and two shoulders of 0.5 m
})

it('does not take the mouth of a junction for a lay-by', async () => {
  const { bays, halfWidths } = await measure({ junctions: [{ x: 170 }] })
  expect(bays).toEqual([])
  expect(halfWidths[170]).toBeCloseTo(3.5, 1)
})

it('corrects the lanes, and gives the extra one to the side that climbs', async () => {
  const { lanes, lanesAhead } = await measure({ fixes: [{ from: 50, to: 100, lanes: 3 }] })
  expect([lanes[49], lanes[50], lanes[99], lanes[100]]).toEqual([2, 3, 3, 2])
  expect(lanesAhead[75]).toBe(1) // downhill
})

it('puts a guard rail along a drop when the map shows none', async () => {
  const ground = (x, z) => (z < -5 && x > 50 && x < 120 ? 6 : 0)
  const { rails } = await measure({ ground })
  expect(rails).toMatchObject([{ side: -1, reason: 'drop', inner: false }])
  expect(rails[0].from).toBeCloseTo(51, -1)
  expect(rails[0].to).toBeCloseTo(119, -1)
})

it('stays on the map, and does not lean like the hillside, where the lidar has too few points', async () => {
  const { line, banks } = await measure({ ground: (x, z) => 0.4 * z + (z > 1 ? 1 : 0), isPrecise: async () => false })
  expect(Math.max(...line.map((p) => Math.abs(p.z)))).toBeLessThan(0.05)
  expect(Math.max(...banks.map(Math.abs))).toBeLessThan(0.01) // it is straight
})

it('moves the road to the strip seen by the lidar when the map is off', async () => {
  // Between 100 and 300 m, the real road is 4 m further left, between a slope and a drop.
  const ground = (x, z) => {
    const offset = z + 4 * Math.min(1, Math.max(0, Math.min(x - 100, 300 - x) / 30))
    return offset > 4 ? 2 * (offset - 4) : offset < -4 ? 2 * (offset + 4) : 0
  }
  const { line, banks, halfWidths, bays } = await measure({ ground })
  const middle = line.filter((p) => p.x > 150 && p.x < 250)
  expect(Math.max(...middle.map((p) => Math.abs(p.z + 4)))).toBeLessThan(1.2)
  expect(Math.max(...middle.map((p) => Math.abs(p.y - 100 + p.x / 20)))).toBeLessThan(0.1)
  expect(Math.max(...banks.map(Math.abs))).toBeLessThan(0.03)
  expect(halfWidths[120]).toBeCloseTo(3.5, 1) // the official width moves with the road
  expect(bays).toHaveLength(1)
})

it('goes straight over a stream whose bridge is not on the map', async () => {
  const { line } = await measure({ ground: (x) => (x > 200 && x < 208 ? 3 : 0) })
  expect(Math.max(...line.slice(150, 250).map((p) => Math.abs(p.y - 100 + p.x / 20)))).toBeLessThan(0.1)
})

it('ignores a wall beside the road when it reads the height and the crossfall', async () => {
  const { line, banks } = await measure({ ground: (_, z) => (z > 2.2 ? -5 : 0) })
  expect(line[200].y).toBeCloseTo(90, 1)
  expect(Math.abs(banks[200])).toBeLessThan(0.01)
})

it('trusts the map before the drop, on both sides of the road', async () => {
  const ground = (x, z) => (z < -5 && x > 50 && x < 120 ? 6 : 0)
  const { rails } = await measure({ ground, rails: [[{ x: 40, z: 4 }, { x: 130, z: 4 }]] })
  expect(rails).toMatchObject([{ from: 40, to: 130, side: 1, reason: 'mapped' }])
})

it('keeps a rail that stands between the lanes and a lay-by', async () => {
  const { rails } = await measure({ rails: [[{ x: 155, z: 3.6 }, { x: 185, z: 3.6 }]] })
  expect(rails).toMatchObject([{ side: 1, inner: true, reason: 'mapped' }])
})

it('takes the sidewalk out of the lanes, and centres the road between the kerb and the other edge', async () => {
  const { line, halfWidths, sidewalks, gutters } = await measure({
    kerbs: edge([[200, 0, 1.5], [400, 0, 1.5]]),
    gutters: edge([[20, 0, -3.6], [100, 0, -3.6]]),
  })
  expect(line[300].z).toBeCloseTo(-1, 1)
  expect(halfWidths[300]).toBeCloseTo(2.5, 1)
  expect(sidewalks).toMatchObject([{ side: 1 }])
  expect(sidewalks[0].widths[100]).toBeCloseTo(2, 1)
  expect(gutters).toMatchObject([{ side: -1 }])
})

it('keeps a straight road straight on rough, flat ground', async () => {
  // A slightly smoother strip winds across the ground, as chance makes them in a field.
  const noise = (x, z) => 0.15 * Math.sin(Math.round(x) * 12.9 + Math.round(z) * 78.2)
  const rough = (x, z) => (Math.abs(z - 2.5 * Math.sin(x / 15)) < 3.5 ? 0 : noise(x, z))
  const { line } = await measure({ ground: rough })
  const sides = line.slice(20, -20).map((p) => p.z)
  expect(Math.max(...sides) - Math.min(...sides)).toBeLessThan(0.8)
})

it('opens a bridge only where the ground really passes below the road', async () => {
  const dip = (depth) => (x) => (Math.abs(x - 100) < 4 ? depth : 0)
  const streams = edge([[100, 0, -20], [100, 0, 20]])
  expect((await measure({ ground: dip(0.3), streams })).bridges).toEqual([]) // a pipe
  const { bridges } = await measure({ ground: dip(3), streams })
  expect(bridges).toMatchObject([{ reason: 'stream', isCovered: false }])
  expect(bridges[0].from).toBeGreaterThan(90)
  expect(bridges[0].to).toBeLessThan(110)
})

it('drives through a false terrace at a steady slope, and leaves a single step alone', () => {
  const hill = Array.from({ length: 200 }, (_, i) => i * 0.1)
  const terrace = hill.map((height, i) => (i >= 80 && i < 115 ? height + 12 : height))
  const isFalse = findFalseLevels(terrace)
  expect(isFalse.slice(80, 115).every(Boolean)).toBe(true)
  expect(isFalse.slice(0, 74).some(Boolean) || isFalse.slice(121).some(Boolean)).toBe(false)
  expect(findFalseLevels(hill.map((height, i) => (i < 100 ? height : height + 12))).some(Boolean)).toBe(false)
})

it('spreads a step so that no street is too steep, and leaves the others alone', () => {
  const step = Array.from({ length: 100 }, (_, i) => (i < 50 ? 0 : 10))
  const eased = limitSlope(step)
  expect(Math.max(...eased.slice(1).map((height, i) => height - eased[i]))).toBeLessThanOrEqual(0.2501)
  expect([eased[10], eased[90]]).toEqual([0, 10])
  const street = step.map((_, i) => i * 0.2)
  limitSlope(street).forEach((height, i) => expect(height).toBeCloseTo(street[i], 9))
})

it('brings a stretch of road onto the line read by hand, and leaves the rest', () => {
  const line = Array.from({ length: 100 }, (_, x) => new Vector3(x, 0, 0))
  const trace = [new Vector3(30, 0, 0), new Vector3(45, 0, 4), new Vector3(60, 0, 4), new Vector3(75, 0, 0)]
  const moves = findTraceMoves(line, line.map(() => new Vector3(0, 0, 1)), trace)
  expect(moves[52]).toBeCloseTo(4, 1)
  expect([moves[10], moves[95]]).toEqual([0, 0])
})

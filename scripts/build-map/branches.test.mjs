import { Vector3 } from 'three'
import { expect, it } from 'vitest'
import { pavedEdges } from '../../src/game/track.ts'
import { listBranches, listPaths, openRoads } from './branches.mjs'
import { createRoadField } from './field.mjs'

/** A road along x, 6 m wide. OpenStreetMap draws it 2 m too far north: z = -2. */
const create = (bank = []) => {
  const xs = Array.from({ length: 200 }, (_, x) => x)
  return { line: xs.map((x) => new Vector3(x, 0, 0)), rights: xs.map(() => new Vector3(0, 0, 1)), halfWidths: xs.map(() => 3), banks: xs.map(() => 0), bays: [], sidewalks: [], rails: [], openLines: [], verges: { left: xs.map(() => bank), right: xs.map(() => bank) } }
}
const way = (id, points, more = {}) => ({ id, kind: 'road', tags: {}, nodes: points.map((_, i) => (i ? id * 10 + i : id)), points: points.map(([x, z]) => ({ x, z })), ...more })
const list = (ways, { bank, ...more } = {}) => {
  const roads = [create(bank)]
  return listBranches(ways, {
    roads, routeNodes: new Set([1, 2, 3, 4]), driven: new Set(), near: createRoadField(roads, roads.map(pavedEdges)),
    widthAt: () => null, isPaved: () => false, isBuilt: () => false, heightOn: () => 0, ...more,
  })
}

it('starts at the edge of the road of the game, even when the map is a little off', () => {
  const [branch, ...others] = list([way(1, [[50, -2], [50, 60]])])
  expect(others).toEqual([])
  expect(branch).toMatchObject({ road: 0, at: 50, side: 1, width: 4, surface: 'asphalt' })
  expect(branch.points[0][1]).toBeGreaterThan(3.3)
  expect(branch.points[0][1]).toBeLessThan(5.5)
})

it('goes both ways from a crossing, and takes the official width', () => {
  const crossing = { ...way(9, [[50, -60], [50, -2], [50, 60]], { kind: 'track' }), nodes: [91, 2, 92] }
  const found = list([crossing], { widthAt: () => 2.6 })
  expect(found.map(({ side }) => side).sort()).toEqual([-1, 1])
  expect(found.every(({ width, surface }) => width === 2.6 && surface === 'gravel')).toBe(true)
})

it('leaves out what climbs a bank, a wall, a car park or the road itself', () => {
  const away = way(1, [[50, -2], [50, 60]])
  expect(list([away], { heightOn: () => 8 })).toEqual([])
  expect(list([away], { bank: [2.2, 2.3, 2.4] })).toEqual([])
  expect(list([away], { bank: [0.4, 0.7, 1] })).toHaveLength(1)
  expect(list([away], { isBuilt: (x, z) => z > 8 })).toEqual([])
  expect(list([away], { isPaved: () => true })).toEqual([])
  expect(list([way(3, [[50, -2], [120, -2]])])).toEqual([])
  expect(list([{ ...away, tags: { tunnel: 'yes' } }])).toEqual([])
})

it('opens a deduced guard rail, never one of the map', () => {
  const branch = { road: 0, at: 50, side: 1, width: 4 }
  const roads = [{ ...create(), rails: [{ from: 0, to: 199, side: 1, reason: 'drop' }] }]
  expect(openRoads(roads, [branch])).toEqual([branch])
  expect(roads[0].rails.map(({ from, to }) => [from, to])).toEqual([[0, 45], [55, 199]])
  expect(roads[0].openLines).toEqual([{ from: 46, to: 54, side: 1 }])
  const fenced = [{ ...create(), rails: [{ from: 0, to: 199, side: 1, reason: 'mapped' }] }]
  expect(openRoads(fenced, [branch])).toEqual([])
  expect(fenced[0].rails).toHaveLength(1)
  // Nobody opens a rail for a footpath.
  expect(openRoads([{ ...create(), rails: [{ from: 0, to: 199, side: 1, reason: 'drop' }] }], [{ ...branch, width: 1.4 }])).toEqual([])
})

it('draws on the map only what the game does not drive on', () => {
  const ways = [way(5, [[0, 50], [100, 50]]), way(6, [[0, 0], [100, 0], [100, 80]])]
  const paths = listPaths(ways, new Set([6]), (x, z) => Math.abs(z), () => true)
  expect(paths[0].points).toEqual([[0, 50], [100, 50]])
  expect(paths[1].points.every(([, z]) => z >= 15)).toBe(true)
})

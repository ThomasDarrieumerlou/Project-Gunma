import { Vector3 } from 'three'
import { expect, it } from 'vitest'
import { listLamps } from './lamps.mjs'
import { createPolePlacer, listSigns, placeRules } from './signs.mjs'

/** A road along x, 6 m wide, driven towards positive x: its right is towards positive z. */
const road = (length, { z = 0, ...rest } = {}) => {
  const points = Array.from({ length }, (_, x) => x)
  return {
    line: points.map((x) => new Vector3(x, 0, z)),
    rights: points.map(() => new Vector3(0, 0, 1)),
    halfWidths: points.map(() => 3),
    bays: [], sidewalks: [], mouths: [], under: [], tunnels: [], links: [], junctions: [],
    ...rest,
  }
}
const none = { limits: [], noOvertaking: [], stops: [], crossings: [], signals: [] }
const at = (x, z = 0) => new Vector3(x, 0, z)

it('writes a speed limit on the road it follows, not on one it crosses', () => {
  const [main, side] = placeRules([road(400), road(400, { z: 100 })], {
    ...none,
    limits: [{ line: [at(50, 2), at(300, 2)], limit: 40 }, { line: [at(200, -60), at(200, 60)], limit: 30 }],
    noOvertaking: [[at(0), at(399)]],
  })
  expect([main.limits[40], main.limits[100], main.limits[200], main.limits[320]]).toEqual([null, 40, 40, null])
  expect(new Set(side.limits)).toEqual(new Set([null]))
  expect(main.noOvertaking).toEqual([{ from: 0, to: 399 }])
})

it('turns a stop towards the cars that reach the junction, and leaves out the side roads', () => {
  const roads = [road(200, { links: [{ at: 100, road: 1, index: 0 }] })]
  const stops = [
    { place: at(92, -1), from: null },
    { place: at(108, 1), from: null },
    { place: at(50), from: at(60) },
    { place: at(100, 7), from: null },
    { place: at(20), from: null },
  ]
  expect(placeRules(roads, { ...none, stops })[0].stops).toEqual([
    { at: 92, facing: 1 },
    { at: 108, facing: -1 },
    { at: 50, facing: -1 },
  ])
})

it('paints a crossing beside its junction, once', () => {
  const roads = [road(200, { mouths: [{ from: 95, to: 105, side: 1 }] })]
  const [{ crossings }] = placeRules(roads, { ...none, crossings: [at(100), at(40), at(42)] })
  expect(crossings).toHaveLength(3)
  for (const crossing of crossings) expect(crossing < 92 || crossing > 108).toBe(true)
  expect(crossings[1] - crossings[0]).toBeGreaterThanOrEqual(8)
})

it('shows a limit to both directions, each on its left, and again on a long road', () => {
  const long = road(900)
  const signs = listSigns(long, { limits: long.line.map(() => 40), stops: [] })
  expect(signs.filter(({ facing }) => facing > 0).map((s) => [s.at, s.side, s.kind])).toEqual([[0, -1, 'limit-40'], [500, -1, 'limit-40']])
  expect(signs.filter(({ facing }) => facing < 0).map((s) => [s.at, s.side])).toEqual([[899, 1], [399, 1]])
})

it('warns of a hairpin from both sides, except in town', () => {
  const radius = 15
  const line = [
    ...Array.from({ length: 100 }, (_, i) => at(i - 100, -radius)),
    ...Array.from({ length: 47 }, (_, i) => at(Math.sin(i / radius) * radius, -Math.cos(i / radius) * radius)),
    ...Array.from({ length: 100 }, (_, i) => at(-i, radius)),
  ]
  const signs = listSigns({ line }, { limits: line.map(() => null), stops: [] })
  const warnings = signs.filter(({ kind }) => kind.startsWith('bend'))
  expect(warnings.map(({ kind, facing }) => [kind, facing])).toEqual([['bend-right', 1], ['bend-left', -1]])
  const boards = signs.filter(({ kind }) => kind.startsWith('chevron'))
  expect(boards.length).toBeGreaterThan(4)
  for (const { kind, facing, side } of boards) expect([kind, side]).toEqual([facing > 0 ? 'chevron-right' : 'chevron-left', -1])
  expect(listSigns({ line }, { limits: line.map(() => 30), stops: [] }).every(({ kind }) => kind === 'limit-30')).toBe(true)
})

it('keeps the poles off the roads, the buildings and each other', () => {
  const place = createPolePlacer([road(100, { mouths: [{ from: 40, to: 50, side: 1 }] })], (x) => x > 70)
  expect(place(0, 20, 1)).toBe(20)
  expect(Math.abs(place(0, 20, 1) - 20)).toBeGreaterThanOrEqual(3)
  const beside = place(0, 45, 1)
  expect(beside < 40 || beside > 50).toBe(true)
  expect(place(0, 90, 1)).toBeNull()
  // Another road runs right where the pole would stand.
  expect(createPolePlacer([road(100), road(100, { z: 6 })], () => false)(0, 50, 1)).toBeNull()
})

it('lights crossings, junctions and towns, and leaves the mountain dark', () => {
  const houses = Array.from({ length: 6 }, (_, i) => ({ outline: [at(400 + i, 20)] }))
  const lamps = listLamps([road(600, { links: [{ at: 210, road: 0, index: 0 }] })], [{ crossings: [100] }], [], houses)
  expect(lamps.slice(0, 2)).toEqual([{ road: 0, at: 100, reason: 'crossing' }, { road: 0, at: 210, reason: 'junction' }])
  const town = lamps.slice(2)
  expect(town.length).toBeGreaterThan(1)
  for (const { at: spot, reason } of town) expect([reason, Math.abs(spot - 402) < 40]).toEqual(['town', true])
})

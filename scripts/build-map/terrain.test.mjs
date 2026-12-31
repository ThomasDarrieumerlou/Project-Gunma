import { expect, test } from 'vitest'
import { findWater, raiseBack } from './terrain.mjs'

test('ground dug too deep comes back up, but not through what is above it', () => {
  const natural = Float32Array.of(10, 10, 10)
  const ground = Float32Array.of(5, 5, 5)
  raiseBack(ground, natural, [{ limit: 8, shares: [[0, 0.5], [1, 0.5], [2, 0]] }])
  expect((ground[0] + ground[1]) / 2).toBeCloseTo(8, 3)
  expect(ground[2]).toBe(5) // no limit there: it was not dug for one
})

test('fills a lake up to its outline where the survey missed the water', () => {
  const grid = { cols: 100, rows: 100, originX: 0, originZ: 0 }
  // 160 m wide, at 10 m. Half of it is read 6 m too high.
  const ground = Float32Array.from({ length: 10_000 }, (_, i) => (i % 100 < 30 || i % 100 > 70 ? 12 : i % 100 < 50 ? 10 + 0.05 * (i % 3) : 16))
  const outline = [[120, 120], [280, 120], [280, 280], [120, 280], [120, 120]].map(([x, z]) => ({ x, z }))
  const [{ level, strips }] = findWater([[outline]], ground, grid)
  expect(level).toBeCloseTo(10, 0)
  expect(strips.length).toBeGreaterThan(39)
  for (const [, from, to] of strips) expect([from, to]).toEqual([29, 70])
  expect(ground[50 * 100 + 60]).toBeLessThan(level)
})

import { expect, it } from 'vitest'
import { createWear } from './wear'
import { findZebras } from './zebras'

type Points = Parameters<typeof findZebras>[1]
const straight: Points = Array.from({ length: 400 }, (_, i) => [0, 0, -i])
/** A straight, then a bend with a radius of 25 m. */
const bent: Points = straight.map((point, i) => (i < 300 ? point : [25 - 25 * Math.cos((i - 300) / 25), 0, -300 - 25 * Math.sin((i - 300) / 25)]))
const wide = (from: number, to: number) => straight.map((_, i) => (i >= from && i < to ? 2 : 0.5))
const kept = (values: boolean[]) => [values.indexOf(true), values.lastIndexOf(true)]

it('wears paint more in bends, at junctions and under the wheels', () => {
  const each = <T>(value: T) => bent.map(() => value)
  const wear = createWear({ points: bent, lanes: each(2), carriageways: each(6), stopLines: [], links: [], crossings: [100] })
  expect(wear(200, 0)).toBe(0) // on the centre line of a straight
  expect(wear(200, 0.75)).toBeGreaterThan(0.05) // a wheel
  expect(wear(100, 0)).toBeGreaterThan(wear(110, 0))
  expect(wear(110, 0)).toBeGreaterThan(0)
  expect(wear(350, 0)).toBeGreaterThan(0.1)
})

it('hatches short widenings, and long ones only in bends', () => {
  expect(kept(findZebras(wide(50, 100), straight))).toEqual([50, 99])
  expect(findZebras(wide(50, 58), straight)).not.toContain(true)
  expect(findZebras(wide(20, 390), straight)).not.toContain(true)
  const [first] = kept(findZebras(wide(20, 390), bent))
  expect(first).toBeGreaterThan(285)
})

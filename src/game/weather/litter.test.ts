import { expect, it } from 'vitest'
import type { Track } from '../track'
import { gatherLeaves, litterAt, shedAt } from './litter'

const LENGTH = 200
/** A road to the north, 6 m wide, with a tunnel at its end. */
const road = () => ({
  points: Array.from({ length: LENGTH }, (_, i) => [0, 0, -i]),
  leftPaved: Array(LENGTH).fill(3), rightPaved: Array(LENGTH).fill(3), banks: Array(LENGTH).fill(0),
  directionAt: () => [0, -1], isInTunnel: (i: number) => i > 150, isUnder: () => false,
}) as unknown as Track

it('takes the leaves of the broadleaf trees beside the road, more on their side and on the edge', () => {
  const track = road()
  expect(shedAt(track, 50, 3)).toBe(0) // nobody looked at the trees
  gatherLeaves(track, { leafyAt: (x, z) => (x > 0 && z > -100 ? 0.25 : 0) })
  expect(shedAt(track, 50, 3)).toBeGreaterThan(2 * shedAt(track, 50, -3))
  expect(shedAt(track, 50, -3)).toBeGreaterThan(0)
  expect(shedAt(track, 140, 3)).toBe(0)
  expect(litterAt(track, 50, 2.9, 1)).toBeGreaterThan(3 * litterAt(track, 50, 0.5, 1))
  expect(litterAt(track, 50, 2.9, 0.1)).toBeCloseTo(0.1 * litterAt(track, 50, 2.9, 1))
  expect(litterAt(track, 50, 2.9, 0)).toBe(0)
})

it('changes little by little along the road, and stops at a tunnel', () => {
  const track = road()
  gatherLeaves(track, { leafyAt: (_, z) => (z > -100 ? 1 : 0) })
  for (let i = 1; i < 150; i++) expect(Math.abs(shedAt(track, i, 0) - shedAt(track, i - 1, 0))).toBeLessThan(0.3)
  expect(shedAt(track, 160, 0)).toBe(0)
})

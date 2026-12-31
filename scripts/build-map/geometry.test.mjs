import { Vector3 } from 'three'
import { expect, it } from 'vitest'
import { drawRoute, easeTightBends } from './geometry.mjs'

it('keeps a long straight straight between two bends', () => {
  const line = drawRoute([[0, 60], [0, 0], [200, 0], [200, 60]].map(([x, z]) => new Vector3(x, 0, z)))
  const straight = line.filter((p) => p.x > 15 && p.x < 185)
  expect(straight.length).toBeGreaterThan(150)
  expect(Math.max(...straight.map((p) => Math.abs(p.z)))).toBeLessThan(0.05)
})

it('opens a hairpin whose sides are too close for its radius', () => {
  const side = (x) => Array.from({ length: 60 }, (_, i) => new Vector3(x, 0, i))
  const line = [...side(0).reverse(), ...[1, 2, 3, 4, 5].map((x) => new Vector3(x, 0, 0)), ...side(6)]
  const eased = easeTightBends(line, 6.5)
  for (let i = 1; i < eased.length - 1; i++) {
    const [before, after] = [eased[i].clone().sub(eased[i - 1]), eased[i + 1].clone().sub(eased[i])]
    expect(before.angleTo(after)).toBeLessThan((after.length() / 6.5) * 1.05)
  }
  for (const p of eased) expect(Math.min(...line.map((q) => q.distanceTo(p)))).toBeLessThan(6.5)
  expect(eased[0].distanceTo(line[0]) + eased.at(-1).distanceTo(line.at(-1))).toBeLessThan(0.01)
})

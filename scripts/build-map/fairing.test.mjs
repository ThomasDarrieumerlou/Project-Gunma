import { Vector3 } from 'three'
import { expect, test } from 'vitest'
import { fairLine } from './fairing.mjs'

const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)

test('a small swing goes away', () => {
  const line = Array.from({ length: 300 }, (_, i) => new Vector3(i, 0, 0.3 * Math.sin(i / 6)))
  const fair = fairLine(line, 0.4)
  expect(Math.max(...fair.slice(40, 260).map((p) => Math.abs(p.z)))).toBeLessThan(0.05)
  expect(gap(fair[0], line[0]) + gap(fair[299], line[299])).toBeLessThan(0.01)
})

test('a real bend stays where it is', () => {
  const line = Array.from({ length: 200 }, (_, i) => (i < 80 ? new Vector3(i, 0, 0) : new Vector3(80 + 25 * Math.sin((i - 80) / 25), 0, 25 - 25 * Math.cos((i - 80) / 25))))
  fairLine(line, 0.4).forEach((p, i) => expect(gap(p, line[i])).toBeLessThan(0.45))
})

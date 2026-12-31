import { expect, test } from 'vitest'
import { evenOut, openBanks } from './pavement.mjs'

const key = (x, z) => (x + 2 ** 25) * 2 ** 26 + z + 2 ** 25

test('a car park reaches the level of its road on a gentle slope', () => {
  const values = new Map()
  for (let x = 0; x <= 30; x++) for (let z = 0; z <= 10; z++) values.set(key(x, z), -1)
  // The road at 0 m, the car park 2 m above, right behind it.
  const heightOf = evenOut(values, (x) => (x < 1 ? 0 : 2), (x) => x < 1)
  expect(heightOf(0, 5)).toBeCloseTo(0, 6)
  expect(heightOf(28, 5)).toBeCloseTo(2, 1)
  for (let x = 1; x <= 30; x++) expect(Math.abs(heightOf(x, 5) - heightOf(x - 1, 5))).toBeLessThan(0.25)
})

test('a bank in the middle of a junction is paved, one that reaches the grass stays', () => {
  const area = { left: 0, right: 20, top: 0, bottom: 20 }
  const isOutside = (x) => x > 15
  expect(openBanks(area, (x, z) => x > 4 && x < 8 && z > 4 && z < 8, isOutside).size).toBe(0)
  expect(openBanks(area, (x, z) => x > 4 && z > 4 && z < 8, isOutside).size).toBe(48)
})

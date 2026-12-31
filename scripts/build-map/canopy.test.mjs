import { expect, it } from 'vitest'
import { heightOf, quadkey, toWorld } from './canopy.mjs'

it('finds the file of a place', () => {
  const [x, y] = toWorld([36.47, 138.87]).map((share) => Math.floor(share * 2 ** 10))
  expect(quadkey(x, y)).toBe('1330021011')
})

it('gives the height of the trees, and nothing where they are too few', () => {
  const heights = [[12, 14, 0], [16, 1, 255], [14, 14, 14]]
  const read = (x, y) => heights[y][x]
  expect(heightOf(read, 0, 0, 2, 2)).toBe(14)
  expect(heightOf(read, 1, 0, 3, 2)).toBe(0)
})

import { expect, test } from 'vitest'
import { createAsphalt, createNoise, GroundSurface } from './surfaces'

test('the noise uses the whole range and repeats without a seam', () => {
  const size = 256
  const data = createNoise(size).image.data as Uint8Array
  const at = (col: number, row: number) => data[4 * (row * size + col)]!
  const reds = Array.from({ length: size * size }, (_, i) => data[4 * i]!)
  expect(reds.reduce((a, b) => Math.min(a, b))).toBe(0)
  expect(reds.reduce((a, b) => Math.max(a, b))).toBe(255)
  for (let row = 0; row < size; row++) expect(Math.abs(at(size - 1, row) - at(0, row))).toBeLessThan(40)
})

test('a tree marks the ground around it, and nothing outside the map', () => {
  const ground = new GroundSurface({ originX: 0, originZ: 0, cell: 4, cols: 10, rows: 10, minY: 0, scaleY: 1, holes: [] })
  const cover = () => Array.from({ length: 25 }, (_, i) => Math.round(255 * ground.treesAt(8 * (i % 5), 8 * Math.floor(i / 5))))
  ground.plant(20, 20)
  expect(cover()).toEqual([
    0, 0, 0, 0, 0,
    0, 25, 40, 25, 0,
    0, 40, 60, 40, 0,
    0, 25, 40, 25, 0,
    0, 0, 0, 0, 0,
  ])
  expect(ground.leafyAt(20, 20)).toBe(0)
  ground.plant(0, 0, true)
  ground.plant(-500, 900)
  expect(cover()[0]).toBe(60)
  expect(ground.leafyAt(0, 0)).toBeCloseTo(60 / 255)
})

test('ground and asphalt never share a shader', () => {
  const ground = new GroundSurface({ originX: 0, originZ: 0, cell: 4, cols: 2, rows: 2, minY: 0, scaleY: 1, holes: [] })
  expect(createAsphalt().customProgramCacheKey()).not.toBe(ground.material.customProgramCacheKey())
})

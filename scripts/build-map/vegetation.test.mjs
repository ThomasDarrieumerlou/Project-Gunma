import { expect, it } from 'vitest'
import { PLANTS } from '../../src/game/vegetation.ts'
import { readLines, readPoints } from './vectorTile.mjs'
import { mapVegetation } from './vegetation.mjs'

it('gives each square to the nearest symbol, as far as its plant reaches', () => {
  const { layout, packed } = mapVegetation(
    [{ x: 100, z: 100, plant: 'field' }, { x: 260, z: 100, plant: 'conifer' }],
    { cols: 200, rows: 50, cell: 4, originX: 0, originZ: 0 },
  )
  const at = (x, z) => PLANTS[packed[Math.floor(z / layout.cell) * layout.cols + Math.floor(x / layout.cell)]]
  expect(packed.length).toBe(layout.cols * layout.rows)
  expect([100, 150, 175, 260, 460, 790].map((x) => at(x, 100))).toEqual(['field', 'field', 'conifer', 'conifer', 'conifer', 'none'])
})

/** A message field: a number, or bytes with their length. All below 128 here. */
const field = (number, value) => (typeof value === 'number' ? [number << 3, value] : [(number << 3) | 2, value.length, ...value])
const text = (value) => [...Buffer.from(value)]

it('reads the symbols of a vector tile, without those of its neighbours', () => {
  const point = (x, y) => field(2, [...field(2, [0, 0]), ...field(3, 1), ...field(4, [9, 2 * x, 2 * y])])
  const layer = [...field(1, text('Anno')), ...point(10, 30), ...point(50, 30), ...field(3, text('code')), ...field(4, field(1, text('6321'))), ...field(5, 40)]
  const tile = Buffer.from([...field(3, layer), ...field(3, field(1, text('Road')))])
  expect(readPoints(tile, 'Anno')).toEqual([{ x: 0.25, y: 0.75, properties: { code: '6321' } }])
  expect(readPoints(Buffer.alloc(0), 'Anno')).toEqual([])
  expect(() => readPoints(tile.subarray(0, 1), 'Anno')).toThrow('cut short')
})

it('reads the lines of a vector tile, several in one feature', () => {
  // Move by (4, 4), draw by (4, 0) then (0, -2). Move by (2, 2), draw by (2, 0).
  const drawn = [9, 8, 8, 18, 8, 0, 0, 3, 9, 4, 4, 10, 4, 0]
  const layer = [...field(1, text('Cliff')), ...field(2, [...field(3, 2), ...field(4, drawn)]), ...field(5, 40)]
  const lines = readLines(Buffer.from(field(3, layer)), 'Cliff').map(({ points }) => points.map((p) => p.map((v) => v * 40)))
  expect(lines).toEqual([[[4, 4], [8, 4], [8, 2]], [[10, 4], [12, 4]]])
})

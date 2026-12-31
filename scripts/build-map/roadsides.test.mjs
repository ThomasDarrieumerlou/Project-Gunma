import { expect, test } from 'vitest'
import { createSurroundings, describeRoadsides } from './roadsides.mjs'

const line = Array.from({ length: 200 }, (_, i) => ({ x: 0, y: 0, z: -i }))
const sides = (height) => line.map(() => [height / 3, height, height])
const nowhere = createSurroundings([], [], { cell: 4, originX: 0, originZ: 0 })

test('the shape of the ground tells what lies on it', () => {
  const found = describeRoadsides({ line, verges: { left: sides(1), right: sides(0) }, bays: [] }, nowhere)
  expect(found).toEqual([
    { from: 0, to: 199, side: -1, soil: 'leaves', drain: 'gutter', wall: 'concrete', isTown: false },
    { from: 0, to: 199, side: 1, soil: 'grass', drain: null, wall: 'concrete', isTown: false },
  ])
})

test('houses, bays and shores change it, and the map file has the last word', () => {
  const near = createSurroundings([[{ x: 10, z: -20 }]], [{ strips: [[-45, 5, 8]] }], { cell: 4, originX: 0, originZ: 0 })
  const road = { line, verges: { left: sides(0), right: sides(0) }, bays: [{ from: 100, side: -1, widths: [2, 2, 2, 2, 2, 2] }] }
  const found = describeRoadsides(road, near, [{ from: 60, to: 70, side: 1, soil: 'leaves' }])
  const at = (i, side) => found.find((s) => s.side === side && i >= s.from && i <= s.to)
  expect(at(20, 1)).toMatchObject({ soil: 'gravel', drain: 'covered', wall: 'stone', isTown: true })
  expect(at(103, -1).soil).toBe('gravel')
  expect(at(103, 1).soil).toBe('grass')
  expect(at(180, 1).soil).toBe('gravel') // the lake
  expect(at(65, 1).soil).toBe('leaves')
})

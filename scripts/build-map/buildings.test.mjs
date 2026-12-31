import { expect, it } from 'vitest'
import { closeOutlines, createBuiltTest, findBuildings } from './buildings.mjs'

const line = (...points) => ({ solid: true, points: points.map(([x, z]) => ({ x, z })) })
// A 10 m square cut in two by the edge of a tile, the second half drawn the other way round.
const halves = [line([5, 0], [0, 0], [0, 10], [5, 10]), line([5, 0.1], [10, 0], [10, 10], [5, 10.1])]

it('joins an outline cut between two tiles, and drops what never closes', () => {
  const closed = closeOutlines([...halves, line([50, 0], [60, 0], [60, 10])])
  expect(closed).toHaveLength(1)
  expect(closed[0].outline.length).toBeGreaterThanOrEqual(6)
})

it('takes the floors from the map when known, and adds the buildings missing from the official outlines', () => {
  const square = (x, size) => [[x, 0], [x + size, 0], [x + size, size], [x, size], [x, 0]].map(([px, z]) => ({ x: px, z }))
  const buildings = findBuildings(halves, [{ outline: square(0, 10), levels: 7 }, { outline: square(30, 5), levels: null }])
  expect(buildings.map(({ floors, height, solid }) => ({ floors, height, solid }))).toEqual([
    { floors: 7, height: 21, solid: true },
    { floors: 1, height: 3, solid: false },
  ])
  const isBuilt = createBuiltTest(buildings)
  expect([isBuilt(5, 5), isBuilt(32, 2), isBuilt(20, 5)]).toEqual([true, true, false])
})

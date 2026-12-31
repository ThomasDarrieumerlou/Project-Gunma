import { Vector3 } from 'three'
import { expect, it } from 'vitest'
import { listGuides } from './guides.mjs'

const road = (points, name, links) => ({ line: points.map(([x, z]) => new Vector3(x, 0, z)), names: [{ from: 0, value: name }], links })
const count = (length) => Array.from({ length }, (_, i) => i)

/** Route 33 goes east for 2 km. Route 28 leaves it at 1 km, towards the north. */
const roads = [
  road(count(2001).map((x) => [x, 0]), 'Route 33', [{ at: 1000, road: 1, index: 0 }]),
  road(count(3001).map((i) => [1000, -i]), 'Route 28', [{ at: 0, road: 0, index: 1000 }]),
]
const places = [
  { name: '東', latin: 'East', ends: [{ road: 0, index: 2000, beyond: 5000 }] },
  { name: '北', latin: 'North', ends: [{ road: 1, index: 3000 }] },
  { name: '西', latin: 'West', ends: [{ road: 0, index: 0 }] },
]

it('tells where each way goes before a junction, on the left of the cars', () => {
  const before = listGuides(roads, places).filter(({ arms }) => arms)
  const eastwards = before.find(({ road, facing }) => road === 0 && facing === 1)
  expect(eastwards.at).toBe(900)
  expect(eastwards.arms.map(({ turn, route, places: [{ latin }] }) => [turn, route, latin])).toEqual([['left', 28, 'North'], ['ahead', 33, 'East']])
  const westwards = before.find(({ road, facing }) => road === 0 && facing === -1)
  expect(westwards.arms.map(({ turn, places: [{ latin }] }) => [turn, latin])).toEqual([['ahead', 'West'], ['right', 'North']])
  // At the end of a road, both ways of the other one. Nobody is sent back.
  const southwards = before.find(({ road }) => road === 1)
  expect(southwards.arms.map(({ turn, places: [{ latin }] }) => [turn, latin])).toEqual([['left', 'East'], ['right', 'West']])
})

it('counts the kilometres along the roads, the closest place first', () => {
  const after = listGuides(roads, places).filter(({ places }) => places)
  const start = after.find(({ road, at, facing }) => road === 0 && at === 130 && facing === 1)
  expect(start.places.map(({ latin, km }) => [latin, km])).toEqual([['North', 4], ['East', 7]])
  expect(after.every(({ places }) => places.every(({ km }) => km >= 1))).toBe(true)
})

it('leaves small streets alone', () => {
  const street = road(count(200).map((i) => [500, i]), 'Ikaho', [{ at: 0, road: 0, index: 500 }])
  const main = { ...roads[0], links: [{ at: 500, road: 1, index: 0 }] }
  expect(listGuides([main, street], [places[0], places[2]]).filter(({ arms }) => arms)).toEqual([])
})

it('takes the shortest way out of the game when a town has several', () => {
  const town = { name: '町', latin: 'Town', ends: [{ road: 0, index: 2000, beyond: 9000 }, { road: 0, index: 0, beyond: 2000 }] }
  const after = listGuides(roads, [town]).filter(({ road, places }) => road === 0 && places)
  expect(after.length).toBeGreaterThan(0)
  expect(after.every(({ facing }) => facing === -1)).toBe(true)
})

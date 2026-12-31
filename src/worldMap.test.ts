import { expect, it } from 'vitest'
import { declutter, findNearest, matches, thin } from './worldMap'

it('finds a place by any part of its names, without accents or case', () => {
  const place = { name: 'Téléphérique', localName: 'ロープウェイ前', road: 0, index: 0 }
  expect(matches(place, 'telepher')).toBe(true)
  expect(matches(place, 'ロープ')).toBe(true)
  expect(matches(place, 'lac')).toBe(false)
})

it('finds the closest road point, within reach only', () => {
  const roads = [{ points: [[0, 0, 0], [10, 0, 0]] }, { points: [[0, 0, 50], [10, 0, 50]] }] as { points: [number, number, number][] }[]
  expect(findNearest(roads, 9, 45, 20)).toEqual({ road: 1, index: 1 })
  expect(findNearest(roads, 9, 25, 5)).toBeNull()
})

it('never lets a mark cover a more important one', () => {
  const mark = { radius: 10, label: 50 }
  expect(declutter([
    { x: 0, y: 0, ...mark },
    { x: 5, y: 0, ...mark }, // on the first one
    { x: -70, y: 0, ...mark }, // its name would reach the first one
    { x: 0, y: 40, ...mark },
  ])).toEqual(['full', 'dot', 'full', 'full'])
  expect(declutter([{ x: 0, y: 0, ...mark }, { x: -40, y: 0, ...mark }])).toEqual(['full', 'icon'])
})

it('keeps the bends of a road and drops the points of its straights', () => {
  const road = Array.from({ length: 201 }, (_, i): [number, number, number] => (i <= 100 ? [i, 0, 0] : [100, 0, i - 100]))
  expect(thin(road, 0.5)).toEqual([[0, 0], [100, 0], [100, 100]])
})

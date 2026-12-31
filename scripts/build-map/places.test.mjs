import { expect, it } from 'vitest'
import { findPlaces } from './places.mjs'

const road = (z) => ({ line: Array.from({ length: 101 }, (_, x) => ({ x, z })) })
const stop = (name, x, z, latinName = null) => ({ name, latinName, x, z })

it('puts each named stop once on the closest road, and names the roads left without any', () => {
  const stops = [stop('湖', 30, 5), stop('湖', 32, -5), stop('橋', 60, 90, 'Bridge'), stop('遠', 50, 500), stop(null, 10, 0)]
  const requested = ['A', 'B', 'C'].map((label, i) => ({ label, roadside: { stops: i ? [] : stops } }))
  expect(findPlaces([road(0), road(100), road(1000)], requested, (p) => p, { 湖: 'Lake' })).toEqual([
    { name: 'Lake', localName: '湖', road: 0, index: 30 },
    { name: 'Bridge', localName: '橋', road: 1, index: 60 },
    { name: 'C', localName: null, road: 2, index: 50 },
  ])
})

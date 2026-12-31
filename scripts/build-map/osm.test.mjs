import { expect, it } from 'vitest'
import { findRoute } from './osm.mjs'

const at = (lat, lon) => ({ lat, lon })
const ways = [
  { id: 1, nodes: [2, 1], geometry: [at(0, 1), at(0, 0)], tags: { lanes: '1' } }, // drawn backwards
  { id: 2, nodes: [2, 9, 3], geometry: [at(0, 1), at(1, 1), at(0, 2)], tags: {} }, // detour
  { id: 3, nodes: [2, 3], geometry: [at(0, 1), at(0, 2)], tags: { bridge: 'yes' } },
  { id: 4, nodes: [3, 4], geometry: [at(0, 2), at(0, 3)], tags: { tunnel: 'yes', lanes: '4', maxheight: '3.8' } },
]

it('follows the shortest road, whatever way it was drawn', () => {
  expect(findRoute(ways, [1, 3])).toMatchObject([
    { lat: 0, lon: 0, lanes: 1, lanesAhead: null, bridge: false, tunnel: null },
    { lat: 0, lon: 1, lanes: 1, lanesAhead: null, bridge: false, tunnel: null },
    { lat: 0, lon: 2, lanes: 2, lanesAhead: 1, bridge: true, tunnel: null },
  ])
})

it('reads the size of a tunnel, and lets the map file complete it', () => {
  expect(findRoute(ways, [1, 4]).at(-1)).toMatchObject({ lanes: 4, tunnel: { width: null, clearance: 3.8 } })
  expect(findRoute(ways, [1, 4], { 4: { width: 7 } }).at(-1).tunnel).toEqual({ width: 7, clearance: 3.8 })
})

it('knows how many lanes go our way', () => {
  const ahead = (tags) => findRoute([{ ...ways[0], tags }], [1, 2])[1].lanesAhead // way 1 is drawn against the route
  expect(ahead({ lanes: '2', oneway: 'yes' })).toBe(0)
  expect(ahead({ lanes: '2', oneway: '-1' })).toBe(2)
  expect(ahead({ lanes: '3', 'lanes:forward': '1', 'lanes:backward': '2' })).toBe(2)
  expect(ahead({ lanes: '3', 'lanes:forward': '1' })).toBe(2)
  expect(ahead({ lanes: '3' })).toBeNull()
})

it('refuses what makes no sense', () => {
  const odd = [{ ...ways[0], tags: { lanes: '1.5' } }]
  expect(() => findRoute(odd, [1, 2])).toThrow('1.5')
  expect(() => findRoute(ways, [1, 77])).toThrow('77')
})

it('goes through every node asked for, and leaves unknown lanes open', () => {
  const small = ways.map((way) => (way.id === 2 ? { ...way, tags: { highway: 'residential' } } : way))
  const route = findRoute(small, [1, 9, 4])
  expect(route.map(({ node }) => node)).toEqual([1, 2, 9, 3, 4])
  expect(route[2]).toMatchObject({ way: 2, lanes: null, lanesAhead: null })
})

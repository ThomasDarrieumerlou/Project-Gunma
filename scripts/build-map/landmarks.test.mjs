import { expect, it } from 'vitest'
import { findLandmarks } from './landmarks.mjs'

it('keeps what is near a road, once, with the closest road point', () => {
  const roads = [{ line: [{ x: 0, z: 0 }, { x: 100, z: 0 }] }]
  const at = (x, z, tags) => ({ x, z, tags })
  const found = findLandmarks(roads, [
    at(90, 20, { amenity: 'public_bath', name: '露天風呂', 'name:en': 'Open-air bath' }),
    at(95, 20, { amenity: 'public_bath' }), // the same one, drawn twice
    at(10, 900, { tourism: 'viewpoint' }), // too far
    at(10, 0, { tourism: 'information' }), // a mere sign
  ], (p) => p)
  expect(found).toEqual([{ kind: 'bath', name: 'Open-air bath', localName: '露天風呂', at: [90, 20], road: 0, index: 1 }])
})

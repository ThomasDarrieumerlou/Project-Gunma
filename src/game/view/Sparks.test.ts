import { Vector3 } from 'three'
import { expect, test } from 'vitest'
import { Sparks } from './Sparks'

const car = { position: new Vector3(), velocity: new Vector3(0, 0, -20) }
const contact = { impact: 0, scrape: 0, floor: 0, jolt: 0, strip: 0, clank: 0, crack: 0, plastic: 0, at: null as Vector3 | null }

test('steel sparks along a rail at speed, then they go out', () => {
  const sparks = new Sparks()
  const run = (seconds: number, more: Partial<typeof contact>) => {
    for (let t = 0; t < seconds; t += 1 / 60) sparks.update(car, { ...contact, ...more }, 1 / 60)
    return sparks.mesh.visible
  }
  const at = new Vector3(1, 0.5, 0)
  expect(run(0.5, {})).toBe(false)
  expect(run(0.5, { at, scrape: 3 })).toBe(false)
  expect(run(0.5, { at, scrape: 20 })).toBe(true)
  const heights = sparks.mesh.geometry.getAttribute('spot')
  for (let i = 0; i < heights.count; i++) expect(heights.getY(i)).toBeGreaterThanOrEqual(0) // none under the road
  expect(run(0.8, {})).toBe(false)
})

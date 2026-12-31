import { expect, it } from 'vitest'
import { clearBuildings } from './ground.mjs'

const outline = [{ x: 0, z: 0 }, { x: 20, z: 0 }, { x: 20, z: 20 }, { x: 0, z: 20 }]
const slope = (x) => x * 0.2

it('lays the ground under a building on the slope around it', async () => {
  // The survey left a flat floor 10 m up, 3 m wider than the building.
  const survey = async (x, z) => (x > -3 && x < 23 && z > -3 && z < 23 ? 10 : slope(x))
  const heightAt = await clearBuildings([{ outline }], survey)
  for (const [x, z] of [[10, 10], [-1.5, 10], [21.5, 4], [5, 21]]) expect(await heightAt(x, z)).toBeCloseTo(slope(x), 0)
  expect(await heightAt(100, 5)).toBe(20)
})

it('keeps the ground around a building that has no cliff', async () => {
  const survey = async (x) => slope(x)
  const heightAt = await clearBuildings([{ outline }], survey)
  expect(await heightAt(-4, 10)).toBeCloseTo(-0.8, 5)
  expect(await heightAt(10, 10)).toBeCloseTo(2, 1)
})

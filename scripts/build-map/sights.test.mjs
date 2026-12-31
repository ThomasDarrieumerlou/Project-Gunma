import { Vector3 } from 'three'
import { expect, it } from 'vitest'
import { pavedEdges } from '../../src/game/track.ts'
import { createRoadField } from './field.mjs'
import { placeCliffs, placeFalls, placeGates, placePylons } from './sights.mjs'

it('hangs the cables between the pylons of a line, each pylon once', () => {
  const towers = [[1, 0], [2, 300], [3, 600], [4, 9000]].map(([id, x]) => ({ id, x, z: 0 }))
  const cables = [{ nodes: [1, 2, 3, 4], voltage: 66_000 }, { nodes: [3, 2], voltage: 66_000 }]
  const { pylons, spans } = placePylons(towers, cables, (x) => x < 1000)
  expect(pylons.map(({ at, height }) => [at[0], height])).toEqual([[0, 36], [300, 36], [600, 36]])
  expect(spans).toEqual([[0, 1], [1, 2], [2, 1]])
})

it('puts the pillars of a torii outside the road that goes through', () => {
  const xs = Array.from({ length: 100 }, (_, x) => x)
  const roads = [{ line: xs.map((x) => new Vector3(x, 0, 0)), halfWidths: xs.map(() => 3), banks: xs.map(() => 0), bays: [], sidewalks: [] }]
  const near = createRoadField(roads, roads.map(pavedEdges))
  const [over, beside] = placeGates([{ points: [{ x: 50, z: 1 }], tags: {} }, { points: [{ x: 20, z: 40 }], tags: { material: 'stone' } }], [{ points: [{ x: 20, z: 30 }, { x: 20, z: 60 }] }], roads, near, () => 0)
  expect(over.at[1]).toBe(0)
  expect(over.width).toBeGreaterThan(7.5)
  expect(beside).toMatchObject({ isStone: true, angle: Math.PI / 2 })
})

it('lets water fall from the top of the drop to where the slope eases, and nowhere else', async () => {
  // A step of 20 m along x, between 0 and 10.
  const heightAt = async (x) => 100 - 2 * Math.min(10, Math.max(0, x))
  const [fall, ...others] = await placeFalls([{ name: 'A', points: [{ x: -3, z: 0 }] }, { points: [{ x: 300, z: 0 }] }], heightAt)
  expect(others).toEqual([])
  expect(fall.points[0][1] - fall.points.at(-1)[1]).toBeGreaterThan(12)
})

it('keeps the rocks off the road and out of what is too far to see', () => {
  const line = [{ x: 0, z: 0 }, { x: 1200, z: 0 }]
  const spots = placeCliffs([line, line], (x) => x)
  expect(spots.every(([x]) => x >= 9 && x <= 850)).toBe(true)
  expect(new Set(spots.map(([x]) => x)).size).toBe(spots.length)
})

import { Vector3 } from 'three'
import { expect, it } from 'vitest'
import { findBridges, measureBeds } from './bridges.mjs'

const count = 60
const road = {
  line: Array.from({ length: count }, (_, i) => new Vector3(i, 100, 0)),
  rights: Array(count).fill(new Vector3(0, 0, 1)),
  banks: Array(count).fill(0),
  halfWidths: Array(count).fill(3.5),
  bays: [],
  sidewalks: [],
}
const stretch = { from: 15, to: 45, isMapped: true, isOverStream: false }
const isGap = (x) => x > 20 && x < 40

it('leaves empty space between the deck and the ground', async () => {
  const heightAt = async (x) => (isGap(x) ? 95 : 100)
  const bridges = await findBridges(road, [stretch], heightAt)
  expect(bridges).toHaveLength(1)
  const bedAt = await measureBeds([{ ...road, bridges }], heightAt)
  expect(bedAt(30, 0)).toBe(95)
  expect(bedAt(5, 0)).toBeUndefined()
  for (const heights of bridges[0].bed) expect(Math.max(...heights)).toBeLessThan(100 - bridges[0].thickness)
})

it('finds the ground on both sides when the lidar sees the deck of a mapped bridge', async () => {
  const heightAt = async (x, z) => (isGap(x) && Math.abs(z) > 4 ? 95 : 100)
  expect(await findBridges(road, [stretch], heightAt)).toMatchObject([{ isCovered: true }])
  expect(await findBridges(road, [{ ...stretch, isMapped: false }], heightAt)).toEqual([])
})

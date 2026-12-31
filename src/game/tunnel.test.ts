import { expect, it } from 'vitest'
import { tunnelArch } from './tunnel'

it.each([
  [1.6, 2.5],
  [3.5, 4.5],
  [8, 4.7],
])('covers a road of half-width %d m with %d m of free height', (road, clearance) => {
  const { halfWidth, wallHeight, crown } = tunnelArch(road, clearance)
  const heightAt = (offset: number) => wallHeight + (crown - wallHeight) * Math.sqrt(1 - (offset / halfWidth) ** 2)
  expect(heightAt(road - 0.5)).toBeGreaterThanOrEqual(clearance - 1e-9)
  expect(heightAt(road)).toBeGreaterThanOrEqual(clearance - 0.7 - 1e-9)
})

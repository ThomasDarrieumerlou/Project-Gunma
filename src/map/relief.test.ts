import { expect, it } from 'vitest'
import { shadeRelief } from './relief'

it('lights the slopes that face the north-west, and keeps flat ground even up to the edges', () => {
  const layout = { cols: 5, rows: 1, cell: 4, scaleY: 1, originX: 0, originZ: 0, minY: 0, holes: [] }
  const red = (heights: number[]) => Array.from({ length: 5 }, (_, i) => shadeRelief(layout, Uint16Array.from(heights))[4 * i]!)
  expect(new Set(red([9, 9, 9, 9, 9])).size).toBe(1)
  const [, rising, , falling] = red([0, 4, 8, 4, 0]) // rises towards the east, so faces the west
  expect(rising).toBeGreaterThan(falling!)
})

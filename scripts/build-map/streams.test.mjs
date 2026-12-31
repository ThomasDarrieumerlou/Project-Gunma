import { expect, it } from 'vitest'
import { findStreams } from './streams.mjs'

const line = (z) => [{ x: 0, z }, { x: 20, z }]
const valley = async (x, z) => Math.abs(z) // the stream runs along z = 0

it('fills the space between two banks, and nothing beyond', async () => {
  const strips = await findStreams({ banks: [line(-2), line(2)], streams: [] }, valley, () => false)
  expect(strips).toHaveLength(2)
  for (const [, from, , to, height] of strips.flat()) {
    expect(Math.abs(from)).toBeCloseTo(2)
    expect(to).toBeCloseTo(0)
    expect(height).toBeLessThan(0.2)
  }
})

it('leaves a single bank and the spots under a road dry', async () => {
  expect(await findStreams({ banks: [line(5)], streams: [] }, valley, () => false)).toEqual([])
  const cut = await findStreams({ banks: [], streams: [line(0)] }, valley, (p) => p.x > 7 && p.x < 13)
  expect(cut).toHaveLength(2)
})

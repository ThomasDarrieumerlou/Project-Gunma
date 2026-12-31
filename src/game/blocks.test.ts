import { expect, it, vi } from 'vitest'
import { BLOCK, Blocks, COARSE, packBlock, packCoarse } from './blocks'

// Two blocks and a bit wide, one and a bit high. Only the first and the last of the first line have a file.
const layout = { originX: -50, originZ: 20, cell: 4, cols: 2 * BLOCK + 40, rows: BLOCK + 9, minY: 0, scaleY: 1, holes: [], blocks: [0, 2] }
const size = layout.cols * layout.rows
const heightOf = (col: number, row: number) => 3 * col + 5 * row
const heights = Uint16Array.from({ length: size }, (_, i) => heightOf(i % layout.cols, Math.floor(i / layout.cols)))
const canopy = Uint8Array.from({ length: size }, (_, i) => (i % layout.cols < BLOCK ? 12 : 0))
const bufferOf = (packed: Uint8Array) => packed.buffer as ArrayBuffer
const coarse = bufferOf(packCoarse(layout, heights, canopy))
const areaOf = (col: number, row: number) => [layout.originX + 4 * col, layout.originZ + 4 * row, layout.originX + 4 * col + 4, layout.originZ + 4 * row + 4] as const

it('gives back the ground it packed, and the coarse one where nothing is loaded', () => {
  const load = vi.fn((block: number) => bufferOf(packBlock(layout, heights, canopy, block)))
  const blocks = new Blocks(layout, coarse, load)
  expect(blocks.treesAt(7, 9)).toBe(0)
  expect(blocks.shareAt(7, 9)).toBe(1)
  expect(blocks.heightAt(7, 9)).toBeCloseTo(heightOf(7, 9)) // an even slope: nothing is lost between the coarse points
  expect(blocks.need(...areaOf(7, 9))).toBe(true)
  expect([blocks.heightAt(7, 9), blocks.treesAt(7, 9)]).toEqual([heightOf(7, 9), 12])
  expect(blocks.need(...areaOf(2 * BLOCK + 39, 3))).toBe(true)
  expect([blocks.heightAt(2 * BLOCK + 39, 3), blocks.treesAt(2 * BLOCK + 39, 3)]).toEqual([heightOf(2 * BLOCK + 39, 3), 0])
  expect(blocks.need(...areaOf(BLOCK + 5, 5))).toBe(true) // it has no file: nothing to wait for
  expect(blocks.need(...areaOf(-900, -900))).toBe(true)
  blocks.need(...areaOf(7, 9))
  expect(load.mock.calls).toEqual([[0], [2]])
  expect(blocks.coarse.cols).toBe(Math.ceil(layout.cols / COARSE))
})

it('frees the block that was left the longest ago', () => {
  const load = vi.fn((block: number) => bufferOf(packBlock(layout, heights, canopy, block)))
  const blocks = new Blocks(layout, coarse, load, 1)
  for (const col of [3, 2 * BLOCK + 3, 3]) expect(blocks.need(...areaOf(col, 3))).toBe(true)
  expect(load.mock.calls).toEqual([[0], [2], [0]])
})

it('asks again for a block that failed, then goes on without it', async () => {
  const silent = vi.spyOn(console, 'error').mockImplementation(() => {})
  const load = vi.fn(() => Promise.reject(new Error('offline')))
  const blocks = new Blocks(layout, coarse, load)
  for (let i = 0; i < 3; i++) {
    expect(blocks.need(...areaOf(3, 3))).toBe(false)
    await new Promise((resolve) => setTimeout(resolve))
  }
  expect(blocks.need(...areaOf(3, 3))).toBe(true)
  expect(load).toHaveBeenCalledTimes(3)
  silent.mockRestore()
})

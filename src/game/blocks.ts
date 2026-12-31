// The ground of a map, cut in blocks: this file writes them (scripts/build-map) and reads them (the game).
import type { TerrainLayout } from './track'

/** Points of the grid in a block, both ways: a kilometre. */
export const BLOCK = 256
/** One height out of so many, both ways, is known everywhere. */
export const COARSE = 4
const TRIES = 3

type Grid = Pick<TerrainLayout, 'cols' | 'rows'>

const acrossOf = ({ cols }: Grid) => Math.ceil(cols / BLOCK)
const coarseSize = ({ cols, rows }: Grid): [cols: number, rows: number] => [Math.ceil(cols / COARSE), Math.ceil(rows / COARSE)]

/** Heights, then trees, line after line. Past the end of the map, the last ones again. */
export function packBlock(layout: Grid, heights: Uint16Array, canopy: Uint8Array, block: number): Uint8Array {
  const { cols, rows } = layout
  const [firstCol, firstRow] = [(block % acrossOf(layout)) * BLOCK, Math.floor(block / acrossOf(layout)) * BLOCK]
  const size = BLOCK * BLOCK
  const [ground, trees] = [new Uint16Array(size), new Uint8Array(size)]
  for (let i = 0; i < size; i++) {
    const from = Math.min(rows - 1, firstRow + Math.floor(i / BLOCK)) * cols + Math.min(cols - 1, firstCol + (i % BLOCK))
    ground[i] = heights[from]!
    trees[i] = canopy[from]!
  }
  return join(ground, trees)
}

/** The same for the whole map. Its trees: how much of the ground they cover, up to 255. */
export function packCoarse(layout: Grid, heights: Uint16Array, canopy: Uint8Array): Uint8Array {
  const [across, down] = coarseSize(layout)
  const [ground, trees] = [new Uint16Array(across * down), new Uint8Array(across * down)]
  for (let i = 0; i < ground.length; i++) {
    const [col, row] = [(i % across) * COARSE, Math.floor(i / across) * COARSE]
    ground[i] = heights[row * layout.cols + col]!
    let [wooded, all] = [0, 0]
    for (let r = row; r < Math.min(layout.rows, row + COARSE); r++) {
      for (let c = col; c < Math.min(layout.cols, col + COARSE); c++, all++) if (canopy[r * layout.cols + c]) wooded++
    }
    trees[i] = Math.round((255 * wooded) / all)
  }
  return join(ground, trees)
}

function join(ground: Uint16Array, trees: Uint8Array): Uint8Array {
  const packed = new Uint8Array(3 * trees.length)
  packed.set(new Uint8Array(ground.buffer), 0)
  packed.set(trees, 2 * trees.length)
  return packed
}

interface Block {
  heights: Uint16Array
  trees: Uint8Array
  /** When it was last asked for. */
  used: number
}

const read = (packed: ArrayBuffer): Pick<Block, 'heights' | 'trees'> => {
  const count = packed.byteLength / 3
  return { heights: new Uint16Array(packed, 0, count), trees: new Uint8Array(packed, 2 * count) }
}

/** The ground around the places in use. Where a block is not there, the coarse heights take its place. */
export class Blocks {
  readonly coarse: Pick<Block, 'heights' | 'trees'> & { cols: number; rows: number }
  private readonly known: Set<number>
  private readonly loaded = new Map<number, Block>()
  /** On their way, and how many times they failed. */
  private readonly asked = new Set<number>()
  private readonly failed = new Map<number, number>()
  private readonly layout: TerrainLayout
  private readonly load: (block: number) => Promise<ArrayBuffer> | ArrayBuffer
  private readonly across: number
  private readonly kept: number
  private time = 0

  // Written in full: scripts/build-map reads this file with plain Node.
  constructor(
    layout: TerrainLayout,
    coarse: ArrayBuffer,
    load: (block: number) => Promise<ArrayBuffer> | ArrayBuffer,
    /** Blocks in memory, 200 KB each. */
    kept = 80,
  ) {
    this.kept = kept
    const [cols, rows] = coarseSize(layout)
    if (coarse.byteLength !== 3 * cols * rows) throw new Error('coarse.bin does not match track.json')
    this.layout = layout
    this.load = load
    this.across = acrossOf(layout)
    this.known = new Set(layout.blocks)
    this.coarse = { ...read(coarse), cols, rows }
  }

  /** Asks for the blocks of an area, in metres. True once they are all there. */
  need(left: number, top: number, right: number, bottom: number): boolean {
    const { originX, originZ, cell } = this.layout
    const [c0, c1] = [left, right].map((x) => Math.floor((x - originX) / cell / BLOCK)) as [number, number]
    const [r0, r1] = [top, bottom].map((z) => Math.floor((z - originZ) / cell / BLOCK)) as [number, number]
    this.time++
    let isReady = true
    for (let row = Math.max(0, r0); row <= r1; row++) {
      for (let col = Math.max(0, c0); col <= Math.min(this.across - 1, c1); col++) {
        const key = row * this.across + col
        if (!this.known.has(key)) continue
        const block = this.loaded.get(key)
        if (block) block.used = this.time
        else {
          this.ask(key)
          isReady &&= this.loaded.has(key)
        }
      }
    }
    return isReady
  }

  /** As stored. Inside the map only. */
  heightAt(col: number, row: number): number {
    const block = this.loaded.get((row >> 8) * this.across + (col >> 8))
    if (block) return block.heights[((row & 255) << 8) | (col & 255)]!
    const { heights, cols, rows } = this.coarse
    const [u, v] = [col / COARSE, row / COARSE]
    const [c, r] = [Math.floor(u), Math.floor(v)]
    const [a, b] = [r * cols + c, Math.min(rows - 1, r + 1) * cols + c]
    const next = c + 1 < cols ? 1 : 0
    const mix = (i: number) => heights[i]! + (heights[i + next]! - heights[i]!) * (u - c)
    return mix(a) + (mix(b) - mix(a)) * (v - r)
  }

  /** Share of the ground covered by trees around a point: 0 or 1 where the block is there. */
  shareAt(col: number, row: number): number {
    if (this.loaded.has((row >> 8) * this.across + (col >> 8))) return this.treesAt(col, row) ? 1 : 0
    const { trees, cols, rows } = this.coarse
    const [c, r] = [Math.floor(col / COARSE), Math.floor(row / COARSE)]
    return c < 0 || r < 0 || c >= cols || r >= rows ? 0 : trees[r * cols + c]! / 255
  }

  /** Metres of the trees on a square of the grid. */
  treesAt(col: number, row: number): number {
    return this.loaded.get((row >> 8) * this.across + (col >> 8))?.trees[((row & 255) << 8) | (col & 255)] ?? 0
  }

  private ask(key: number): void {
    if (this.asked.has(key)) return
    const keep = (packed: ArrayBuffer) => {
      if (packed.byteLength !== 3 * BLOCK * BLOCK) throw new Error('wrong size')
      this.loaded.set(key, { ...read(packed), used: this.time })
      this.forget()
    }
    const packed = this.load(key)
    if (packed instanceof ArrayBuffer) return keep(packed)
    this.asked.add(key)
    packed.then(keep).catch((cause: unknown) => {
      const count = (this.failed.get(key) ?? 0) + 1
      this.failed.set(key, count)
      console.error(`Ground, block ${key}:`, cause)
      if (count >= TRIES) this.known.delete(key) // the coarse ground is better than a game that waits forever
    }).finally(() => this.asked.delete(key))
  }

  private forget(): void {
    while (this.loaded.size > this.kept) {
      const [oldest] = [...this.loaded].reduce((a, b) => (b[1].used < a[1].used ? b : a))
      this.loaded.delete(oldest)
    }
  }
}

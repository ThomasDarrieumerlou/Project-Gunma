import type { Blocks } from './blocks'

/** What grows somewhere. Its place in this list is its number in vegetation.bin. `none`: the source says nothing there. */
export const PLANTS = ['none', 'conifer', 'broadleaf', 'bamboo', 'orchard', 'field', 'paddy', 'wasteland'] as const
export type Plant = (typeof PLANTS)[number]

/** Grid of vegetation.bin, one byte per square. It starts at the same corner as the terrain. */
export interface VegetationLayout {
  cell: number
  cols: number
  rows: number
}

/** What really grows around the roads, from the official map. */
export class Vegetation {
  readonly layout: VegetationLayout & { originX: number; originZ: number }
  readonly kinds: Uint8Array

  constructor(layout: Vegetation['layout'], kinds: Uint8Array) {
    this.layout = layout
    this.kinds = kinds
    if (kinds.length !== layout.cols * layout.rows) throw new Error('vegetation.bin does not match track.json')
  }

  at(x: number, z: number): Plant {
    const { cell, cols, rows, originX, originZ } = this.layout
    const [col, row] = [Math.floor((x - originX) / cell), Math.floor((z - originZ) / cell)]
    return col < 0 || row < 0 || col >= cols || row >= rows ? 'none' : PLANTS[this.kinds[row * cols + col]!]!
  }
}

/** How tall the trees really are, seen from space: metres on each square of the terrain, 0 without a tree. */
export class Canopy {
  private readonly layout: { cols: number; rows: number; cell: number; originX: number; originZ: number }
  private readonly heights: Uint8Array | Blocks

  // Written in full: scripts/build-map reads this file with plain Node.
  constructor(
    layout: { cols: number; rows: number; cell: number; originX: number; originZ: number },
    heights: Uint8Array | Blocks,
  ) {
    this.layout = layout
    this.heights = heights
    if (heights instanceof Uint8Array && heights.length !== layout.cols * layout.rows) throw new Error('The trees do not match the terrain')
  }

  at(x: number, z: number): number {
    const { cell, cols, rows, originX, originZ } = this.layout
    const [col, row] = [Math.round((x - originX) / cell), Math.round((z - originZ) / cell)]
    if (col < 0 || row < 0 || col >= cols || row >= rows) return 0
    return this.heights instanceof Uint8Array ? this.heights[row * cols + col]! : this.heights.treesAt(col, row)
  }

  /** Whether trees cover a spot, even where the map is not loaded. */
  isWooded(x: number, z: number): boolean {
    if (this.heights instanceof Uint8Array) return this.at(x, z) > 0
    const { cell, originX, originZ } = this.layout
    return this.heights.shareAt(Math.floor((x - originX) / cell), Math.floor((z - originZ) / cell)) >= 0.5
  }
}

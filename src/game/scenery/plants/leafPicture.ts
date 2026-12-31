// Leaves drawn by the code, as with a brush: a few flat tones, dark between them.
import { DataTexture, LinearFilter, LinearMipmapLinearFilter } from 'three'

const CELL = 256
/** Places in the picture. In winter, `twigs` replaces the leaves of the first line, `wood` and `shade` are full. */
export const LEAF_CELLS = { broad: [0, 0], loose: [1, 0], cedar: [2, 0], bamboo: [3, 0], twigs: [0, 1], wood: [1, 1], shade: [2, 1], needles: [3, 1] } as const
export type LeafCell = keyof typeof LEAF_CELLS
export const LEAF_GRID = [4, 2] as const

const [WIDTH, HEIGHT] = [CELL * LEAF_GRID[0], CELL * LEAF_GRID[1]]
const INK = 0.06

interface Stroke {
  /** Where it starts, from 0 to 1 in its cell, y up. */
  x: number
  y: number
  /** Radians. 0 goes right. */
  angle: number
  length: number
  width: number
  tone: number
  isWood?: boolean
}

/** Red: tone. Green: 1 for a leaf, 0 for wood. Both times alpha, so that a smaller picture stays exact. */
export function createLeafPicture(): DataTexture {
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const between = (low: number, high: number) => low + (high - low) * random()
  const data = new Uint8Array(4 * WIDTH * HEIGHT)
  const put = (cell: LeafCell, col: number, row: number, tone: number, isLeaf: boolean) => {
    if (col < 2 || row < 2 || col >= CELL - 2 || row >= CELL - 2) return
    const [cx, cy] = LEAF_CELLS[cell]
    data.set([255 * tone, isLeaf ? 255 : 0, 0, 255], 4 * ((cy * CELL + row) * WIDTH + cx * CELL + col))
  }
  /** A pointed leaf, with a dark line around it. */
  const stroke = (cell: LeafCell, { x, y, angle, length, width, tone, isWood = false }: Stroke) => {
    const [dx, dy] = [Math.cos(angle), Math.sin(angle)]
    const reach = Math.ceil((length / 2 + width) * CELL)
    const [mx, my] = [(x + (dx * length) / 2) * CELL, (y + (dy * length) / 2) * CELL]
    for (let row = Math.floor(my - reach); row <= my + reach; row++) {
      for (let col = Math.floor(mx - reach); col <= mx + reach; col++) {
        const [px, py] = [(col + 0.5) / CELL - x, (row + 0.5) / CELL - y]
        const along = (px * dx + py * dy) / length
        if (along < 0 || along > 1) continue
        const half = (width / 2) * (isWood ? 1 - 0.75 * along : Math.sin(Math.PI * along ** 0.8))
        const inside = half - Math.abs(py * dx - px * dy)
        if (inside > 0) put(cell, col, row, !isWood && inside * CELL < 1.1 ? INK : tone, !isWood)
      }
    }
  }

  // A clump of round leaves: dark at the back and below, light on top.
  for (const [count, spread, tone] of [[230, 0.36, 0.14], [150, 0.34, 0.42], [70, 0.27, 0.8]] as const) {
    for (let i = 0; i < count; i++) {
      const [turn, out] = [between(0, 2 * Math.PI), spread * Math.sqrt(random())]
      const up = tone > 0.7 ? 0.1 : tone > 0.3 ? 0.03 : 0
      stroke('broad', { x: 0.5 + out * Math.cos(turn), y: 0.5 + up + out * Math.sin(turn), angle: turn + between(-0.9, 0.9), length: between(0.08, 0.13), width: between(0.045, 0.065), tone: tone * between(0.85, 1.15) })
    }
  }
  // Small leaves on sprays that spread sideways, with the sky between them.
  for (const tone of [0.16, 0.42, 0.78]) {
    for (let spray = 0; spray < 15; spray++) {
      const [turn, out] = [between(0, 2 * Math.PI), 0.3 * Math.sqrt(random())]
      const [x, y] = [0.5 + 1.15 * out * Math.cos(turn), 0.5 + 0.8 * out * Math.sin(turn) + 0.06 * tone]
      const way = (x < 0.5 ? Math.PI : 0) + between(-0.6, 0.6)
      for (let i = 0; i < 9; i++) {
        const at = i * 0.016
        stroke('loose', { x: x + at * Math.cos(way), y: y + at * Math.sin(way), angle: way + (i % 2 ? 1 : -1) * between(0.3, 1), length: between(0.055, 0.09), width: between(0.032, 0.046), tone: tone * between(0.85, 1.15) })
      }
    }
  }
  // Needles of a pine, in brushes that point up.
  for (const [count, tone] of [[26, 0.13], [20, 0.4], [12, 0.76]] as const) {
    for (let i = 0; i < count; i++) {
      const [x, y] = [0.5 + between(-0.36, 0.36), 0.44 + between(-0.1, 0.1) + 0.08 * tone]
      for (let k = 0; k < 13; k++) stroke('needles', { x, y, angle: Math.PI / 2 + (k / 12 - 0.5) * 3.4 + between(-0.1, 0.1), length: between(0.09, 0.15), width: 0.017, tone: tone * between(0.85, 1.15) })
    }
  }
  // Fronds of a cedar, that hang from the end of a branch.
  for (const [count, tone] of [[46, 0.12], [32, 0.4], [16, 0.75]] as const) {
    for (let i = 0; i < count; i++) {
      const angle = -Math.PI / 2 + between(-1.75, 1.75)
      const start = { x: 0.5 + between(-0.13, 0.13), y: between(0.55, 0.72) + (tone > 0.7 ? 0.05 : 0) }
      const length = between(0.2, 0.42) * (tone > 0.7 ? 0.75 : 1)
      stroke('cedar', { ...start, angle, length, width: 0.035, tone })
      for (let k = 1; k < 7; k++) {
        for (const side of [-1, 1]) {
          const at = (k / 7) * length
          stroke('cedar', { x: start.x + at * Math.cos(angle), y: start.y + at * Math.sin(angle), angle: angle + side * 0.65, length: 0.085 * (1.15 - k / 9), width: 0.024, tone: tone * between(0.85, 1.15) })
        }
      }
    }
  }
  // Long thin leaves in bunches.
  for (const tone of [0.15, 0.45, 0.8]) {
    for (let bunch = 0; bunch < 16; bunch++) {
      const [x, y] = [0.5 + between(-0.3, 0.3), 0.55 + between(-0.25, 0.3)]
      for (let i = 0; i < 6; i++) stroke('bamboo', { x, y, angle: -Math.PI / 2 + between(-1.3, 1.3), length: between(0.13, 0.24), width: 0.028, tone: tone * between(0.85, 1.15) })
    }
  }
  // Bare twigs, that fork.
  const fork = (x: number, y: number, angle: number, length: number, depth: number) => {
    stroke('twigs', { x, y, angle, length, width: 0.007 + 0.005 * depth, tone: 0.45, isWood: true })
    if (!depth) return
    for (const side of [-1, 0, 1]) {
      const at = length * between(0.55, 0.95)
      fork(x + at * Math.cos(angle), y + at * Math.sin(angle), angle + side * between(0.35, 0.75) + between(-0.1, 0.1), length * between(0.55, 0.75), depth - 1)
    }
  }
  for (let i = 0; i < 5; i++) fork(0.5, 0.42, 0.35 + (i / 4) * (Math.PI - 0.7), 0.2, 3)

  for (let row = 0; row < CELL; row++) {
    for (let col = 0; col < CELL; col++) {
      const [cx, cy] = LEAF_CELLS.wood
      const streak = 0.42 + 0.16 * Math.sin(col * 0.35 + 1.5 * Math.sin(row * 0.045)) + 0.1 * Math.sin(col * 0.9 + row * 0.02)
      data.set([255 * streak, 0, 0, 255], 4 * ((cy * CELL + row) * WIDTH + cx * CELL + col))
      const [sx, sy] = LEAF_CELLS.shade
      data.set([255 * 0.1, 255, 0, 255], 4 * ((sy * CELL + row) * WIDTH + sx * CELL + col))
    }
  }
  const texture = new DataTexture(data, WIDTH, HEIGHT)
  texture.magFilter = LinearFilter
  texture.minFilter = LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}

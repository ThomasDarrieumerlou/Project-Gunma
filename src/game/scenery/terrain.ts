import { BufferAttribute, BufferGeometry, type MeshLambertMaterial } from 'three'
import type { Blocks } from '../blocks'
import { triangleHeight } from '../ground'
import type { TerrainLayout } from '../track'
import type { Canopy, Vegetation } from '../vegetation'
import { GroundSurface } from './surfaces'

/** How a chunk is cut: the points of the grid it uses, from its corner, and its triangles. */
interface Pattern {
  points: [col: number, row: number][]
  indices: Uint16Array
}

export class Terrain {
  readonly surface: GroundSurface
  private readonly holes: Set<number>
  private readonly patterns = new Map<string, Pattern>()

  constructor(
    readonly layout: TerrainLayout,
    /** Heights as stored: all of them, or those around the places in use. */
    private readonly samples: Uint16Array | Blocks,
    /** What grows there. Nothing known without it. */
    readonly vegetation: Vegetation | null = null,
    readonly canopy: Canopy | null = null,
  ) {
    if (samples instanceof Uint16Array && samples.length !== layout.cols * layout.rows) throw new Error('The heights do not match the terrain')
    this.holes = new Set(layout.holes)
    this.surface = new GroundSurface(layout, vegetation, canopy)
  }

  get material(): MeshLambertMaterial {
    return this.surface.material
  }

  private vertex(col: number, row: number): number {
    const { cols, rows, minY, scaleY } = this.layout
    const c = Math.min(cols - 1, Math.max(0, col))
    const r = Math.min(rows - 1, Math.max(0, row))
    return minY + (this.samples instanceof Uint16Array ? this.samples[r * cols + c]! : this.samples.heightAt(c, r)) * scaleY
  }

  /** Asks for the ground of an area, in metres. True once it is all there. */
  need(left: number, top: number, right: number, bottom: number): boolean {
    return this.samples instanceof Uint16Array || this.samples.need(left, top, right, bottom)
  }

  /** How thick the woods are around a spot, 0 to 1, even where nothing is loaded. */
  woodsAt(x: number, z: number): number {
    const { cell, originX, originZ } = this.layout
    if (this.samples instanceof Uint16Array) return this.surface.treesAt(x, z)
    return this.samples.shareAt(Math.floor((x - originX) / cell), Math.floor((z - originZ) / cell))
  }

  /** The ground seen from very high: one point out of `step`, whatever it is made of. */
  createOverview(firstCol: number, firstRow: number, lastCol: number, lastRow: number, step: number): BufferGeometry {
    const { cell, originX, originZ } = this.layout
    const [across, down] = [Math.ceil((lastCol - firstCol) / step) + 1, Math.ceil((lastRow - firstRow) / step) + 1]
    const [positions, normals, indices]: number[][] = [[], [], []]
    for (let r = 0; r < down; r++) {
      for (let c = 0; c < across; c++) {
        const [col, row] = [firstCol + c * step, firstRow + r * step]
        positions!.push(originX + col * cell, this.vertex(col, row), originZ + row * cell)
        const [nx, ny, nz] = [this.vertex(col - step, row) - this.vertex(col + step, row), 2 * step * cell, this.vertex(col, row - step) - this.vertex(col, row + step)]
        const length = Math.hypot(nx, ny, nz)
        normals!.push(nx / length, ny / length, nz / length)
        const a = r * across + c
        if (c < across - 1 && r < down - 1) indices!.push(a, a + across, a + 1, a + 1, a + across, a + across + 1)
      }
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions!), 3))
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals!), 3))
    geometry.setIndex(new BufferAttribute(new Uint32Array(indices!), 1))
    return geometry
  }

  /** Fills a square block of `size` points for the physics engine, turned by a quarter: its lines go east, its columns go north. */
  writeHeights(target: Float32Array, firstCol: number, firstRow: number, size: number, hole: number): void {
    const { cols, rows } = this.layout
    target.fill(hole)
    const [width, depth] = [Math.min(size, cols - firstCol), Math.min(size, rows - firstRow)]
    for (let col = 0; col < width; col++) {
      for (let row = 0; row < depth; row++) target[col * size + size - 1 - row] = this.vertex(firstCol + col, firstRow + row)
    }
    for (const square of this.holes) {
      const [col, row] = [(square % cols) - firstCol, Math.floor(square / cols) - firstRow]
      for (const c of [col, col + 1]) for (const r of [row, row + 1]) if (c >= 0 && c < size && r >= 0 && r < size) target[c * size + size - 1 - r] = hole
    }
  }

  heightAt(x: number, z: number): number {
    const u = (x - this.layout.originX) / this.layout.cell
    const v = (z - this.layout.originZ) / this.layout.cell
    const col = Math.floor(u)
    const row = Math.floor(v)
    return triangleHeight(
      this.vertex(col, row),
      this.vertex(col + 1, row),
      this.vertex(col, row + 1),
      this.vertex(col + 1, row + 1),
      u - col,
      v - row,
    )
  }

  /**
   * A piece of ground of `size` squares, drawn with one point out of `step`: 1, 2, 4 or 8.
   * Its edges keep every point, so that it fits any other piece without a gap.
   */
  createChunk(firstCol: number, firstRow: number, size: number, step: number): BufferGeometry {
    const { cols, rows, cell, originX, originZ } = this.layout
    const width = Math.min(size, cols - 1 - firstCol)
    const depth = Math.min(size, rows - 1 - firstRow)
    const isHole = (col: number, row: number) => this.holes.has((firstRow + row) * cols + firstCol + col)
    let hasHole = false
    if (this.holes.size) for (let row = 0; row < depth; row++) for (let col = 0; col < width; col++) hasHole ||= isHole(col, row)
    let fit = hasHole ? 1 : step
    while (width % fit || depth % fit) fit /= 2 // at the end of the map
    const { points, indices } = hasHole ? cut(width, depth, 1, isHole) : this.patternOf(width, depth, fit)

    const positions = new Float32Array(points.length * 3)
    const normals = new Float32Array(points.length * 3)
    points.forEach(([c, r], i) => {
      const [col, row] = [firstCol + c, firstRow + r]
      positions[3 * i] = originX + col * cell
      positions[3 * i + 1] = this.vertex(col, row)
      positions[3 * i + 2] = originZ + row * cell
      // From the whole grid rather than the chunk, so that no seam shows.
      const nx = this.vertex(col - 1, row) - this.vertex(col + 1, row)
      const nz = this.vertex(col, row - 1) - this.vertex(col, row + 1)
      const length = Math.hypot(nx, 2 * cell, nz)
      normals[3 * i] = nx / length
      normals[3 * i + 1] = (2 * cell) / length
      normals[3 * i + 2] = nz / length
    })
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(positions, 3))
    geometry.setAttribute('normal', new BufferAttribute(normals, 3))
    geometry.setIndex(new BufferAttribute(indices, 1))
    return geometry
  }

  /** Most chunks are cut the same way. */
  private patternOf(width: number, depth: number, step: number): Pattern {
    const key = [width, depth, step].join()
    let pattern = this.patterns.get(key)
    if (!pattern) this.patterns.set(key, (pattern = cut(width, depth, step)))
    return pattern
  }
}

function cut(width: number, depth: number, step: number, isHole: (col: number, row: number) => boolean = () => false): Pattern {
  const points: Pattern['points'] = []
  const indices: number[] = []
  const known = new Map<number, number>()
  const at = (col: number, row: number) => {
    const key = row * (width + 1) + col
    let index = known.get(key)
    if (index === undefined) {
      known.set(key, (index = points.length))
      points.push([col, row])
    }
    return index
  }
  for (let row = 0; row < depth; row += step) {
    for (let col = 0; col < width; col += step) {
      if (isHole(col, row)) continue
      const [right, bottom] = [col + step, row + step]
      if (step === 1 || (col > 0 && row > 0 && right < width && bottom < depth)) {
        const [a, b, c, d] = [at(col, row), at(right, row), at(col, bottom), at(right, bottom)]
        indices.push(a, c, b, b, c, d)
        continue
      }
      // On the edge of the chunk: a fan around the middle of the square, through every point of that edge.
      const ring: number[] = []
      const along = (isEdge: boolean, spot: (k: number) => [number, number]) => {
        for (let k = 0; k < step; k += isEdge ? 1 : step) ring.push(at(...spot(k)))
      }
      along(col === 0, (k) => [col, row + k])
      along(bottom === depth, (k) => [col + k, bottom])
      along(right === width, (k) => [right, bottom - k])
      along(row === 0, (k) => [right - k, row])
      const middle = at(col + step / 2, row + step / 2)
      ring.forEach((point, i) => indices.push(middle, point, ring[(i + 1) % ring.length]!))
    }
  }
  return { points, indices: Uint16Array.from(indices) }
}

import { Group, Mesh, type BufferGeometry } from 'three'
import type { Terrain } from '../scenery/terrain'
import type { Track } from '../track'
import type { ViewSettings } from './settings'
import type { Area } from './View'

export const CHUNK = 32 // squares of the grid
const MANY = 600 // chunks: a picture of more is taken from very high
const LATE = 1 // draw order: the ground is hidden by most of the rest

interface Chunk {
  col: number
  row: number
  /** Metres. */
  area: Area
  /** Beside a road, the ground is always fine: a coarse one could cover it. */
  hasRoad: boolean
  mesh: Mesh | null
  /** One point out of `step` is drawn. */
  step: number
  /** The step it should have, 0 when it is too far. */
  wanted: number
}

/** The ground around the camera: built when it comes close, thrown away when it is far. */
export class TerrainView {
  readonly root = new Group()
  /** All those of the map, line after line. */
  private readonly chunks: Chunk[] = []
  /** Those that are drawn. */
  private readonly built = new Set<Chunk>()
  private readonly across: number
  /** Closest first. */
  private waiting: Chunk[] = []

  constructor(
    private readonly terrain: Terrain,
    tracks: Track[],
    private readonly settings: ViewSettings,
  ) {
    const { cols, rows, cell, originX, originZ } = terrain.layout
    const size = CHUNK * cell
    this.across = Math.ceil((cols - 1) / CHUNK)
    const key = (x: number, z: number) => `${Math.floor((x - originX) / size)},${Math.floor((z - originZ) / size)}`
    const roads = new Set(
      tracks.flatMap(({ points, left, right }) =>
        points.flatMap(([x, , z], i) => {
          const reach = Math.max(left[i]!, right[i]!) + 2 * cell
          return [-reach, reach].flatMap((dx) => [-reach, reach].map((dz) => key(x + dx, z + dz)))
        }),
      ),
    )
    for (let row = 0; row < rows - 1; row += CHUNK) {
      for (let col = 0; col < cols - 1; col += CHUNK) {
        const [left, top] = [originX + col * cell, originZ + row * cell]
        const area = { left, top, right: left + size, bottom: top + size }
        const hasRoad = roads.has(`${col / CHUNK},${row / CHUNK}`)
        this.chunks.push({ col, row, area, hasRoad, mesh: null, step: 0, wanted: 0 })
      }
    }
  }

  /** Decides what to load around a spot, and drops the rest. */
  aim(x: number, z: number): void {
    const { distance, margin, details } = this.settings
    const gaps = new Map<Chunk, number>()
    const reach = distance + margin
    for (const chunk of new Set([...this.built, ...this.within({ left: x - reach, right: x + reach, top: z - reach, bottom: z + reach })])) {
      const { left, right, top, bottom } = chunk.area
      const gap = Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - z, 0, z - bottom))
      if (gap > distance + (chunk.mesh ? margin : 0)) {
        this.drop(chunk)
        continue
      }
      chunk.wanted = chunk.hasRoad ? 1 : (details.findLast(({ from }) => gap >= from)?.step ?? 1)
      if (chunk.wanted !== chunk.step) gaps.set(chunk, gap)
    }
    this.waiting = [...gaps.keys()].sort((a, b) => gaps.get(a)! - gaps.get(b)!)
  }

  /** The chunks that touch an area. */
  private within({ left, right, top, bottom }: Area): Chunk[] {
    const { cell, originX, originZ } = this.terrain.layout
    const size = CHUNK * cell
    const down = this.chunks.length / this.across
    const found: Chunk[] = []
    for (let row = Math.max(0, Math.floor((top - originZ) / size)); row <= Math.min(down - 1, (bottom - originZ) / size); row++) {
      for (let col = Math.max(0, Math.floor((left - originX) / size)); col <= Math.min(this.across - 1, (right - originX) / size); col++) found.push(this.chunks[row * this.across + col]!)
    }
    return found
  }

  /** Builds some of what is missing, where the ground is there. */
  build(count: number): void {
    const { cell } = this.terrain.layout
    const [ready, late] = [[], []] as [Chunk[], Chunk[]]
    for (const chunk of this.waiting) {
      const { left, right, top, bottom } = chunk.area
      if (ready.length < count) (this.terrain.need(left - cell, top - cell, right + cell, bottom + cell) ? ready : late).push(chunk)
      else late.push(chunk)
    }
    this.waiting = late
    for (const chunk of ready) {
      const { wanted } = chunk
      this.drop(chunk)
      chunk.wanted = chunk.step = wanted
      chunk.mesh = this.create(chunk, wanted)
      this.built.add(chunk)
    }
  }

  /** Shows only this area while `draw` runs, as finely as a pixel of `scale` metres deserves. */
  drawArea(area: Area, scale: number, draw: () => void): void {
    const step = [8, 4, 2].find((size) => size * this.terrain.layout.cell <= 2 * scale) ?? 1
    for (const { mesh } of this.built) mesh!.visible = false
    const chunks = this.within(area)
    const shown = chunks.length > MANY ? [this.overview(chunks, scale)] : chunks.map((chunk) => this.create(chunk, step))
    draw()
    for (const mesh of shown) throwAway(mesh)
    for (const { mesh } of this.built) mesh!.visible = true
  }

  /** One coarse piece of ground instead of thousands of chunks. */
  private overview(chunks: Chunk[], scale: number): Mesh {
    const { terrain, terrain: { layout: { cols, rows, cell } } } = this
    const [first, last] = [chunks[0]!, chunks.at(-1)!]
    const step = Math.max(8, 2 ** Math.ceil(Math.log2((4 * scale) / cell))) // four pixels
    return this.show(terrain.createOverview(first.col, first.row, Math.min(cols - 1, last.col + CHUNK), Math.min(rows - 1, last.row + CHUNK), step))
  }

  private create({ col, row }: Chunk, step: number): Mesh {
    return this.show(this.terrain.createChunk(col, row, CHUNK, step))
  }

  private show(geometry: BufferGeometry): Mesh {
    const mesh = new Mesh(geometry, this.terrain.material)
    mesh.matrixAutoUpdate = false
    mesh.renderOrder = LATE
    this.root.add(mesh)
    return mesh
  }

  private drop(chunk: Chunk): void {
    if (chunk.mesh) throwAway(chunk.mesh)
    this.built.delete(chunk)
    chunk.mesh = null
    chunk.step = chunk.wanted = 0
  }
}

function throwAway(mesh: Mesh): void {
  mesh.removeFromParent()
  mesh.geometry.dispose()
}

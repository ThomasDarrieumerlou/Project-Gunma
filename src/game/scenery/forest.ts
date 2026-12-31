import { Group, InstancedBufferAttribute, InstancedMesh, MathUtils, Matrix4 } from 'three'
import { POINT_SPACING, type MapData, type Track } from '../track'
import type { Plant } from '../vegetation'
import { bushSettings } from './plants/plantSettings'
import { createFarTree, createFarTreeMaterial } from './plants/treeMaterials'
import { TREE_SHAPES, undersideAt, type TreeShape } from './plants/treeShapes'
import { findWays } from './plants/ways'
import { PLOT, squareOf } from './plots'
import type { Terrain } from './terrain'

/** Trees of a place. */
interface Grove {
  /** Tops seen from the sky on a hectare full of trees. */
  perHectare: number
  /** How far they stand from regular rows, as a share of the space between two: 0 in an orchard. */
  disorder: number
  /** Share of them that follow the seasons. The others stay green. */
  leafy: number
  /** Metres, for the smallest and the tallest, where nothing measured them. */
  height: [number, number]
  /** Share of the ground with trees, where nothing tells where they are. */
  cover?: number
}

export const forestSettings = {
  /** Numbers counted on aerial photos of Haruna, give or take a quarter. Where the map says nothing, a mixed forest. No tree in the fields. */
  groves: {
    none: { perHectare: 200, disorder: 0.7, leafy: 0.6, height: [9, 20] },
    conifer: { perHectare: 400, disorder: 0.35, leafy: 0.08, height: [12, 22] },
    broadleaf: { perHectare: 165, disorder: 0.75, leafy: 0.9, height: [8, 17] },
    bamboo: { perHectare: 400, disorder: 0.8, leafy: 0, height: [9, 14] },
    orchard: { perHectare: 204, disorder: 0, leafy: 1, height: [3, 4.2] },
    wasteland: { perHectare: 165, disorder: 0.8, leafy: 0.7, height: [3, 9], cover: 0.3 },
  } as Partial<Record<Plant, Grove>>,
  /** Each tree is this much smaller or taller than the forest measured around it. */
  uneven: [0.85, 1.12],
  /** Metres from a road. All the trees up to `full`, then fewer and wider ones from `thin` to `reach`, and none beyond. */
  distance: { full: 25, thin: 40, reach: 75 },
  /** Share of the trees that is left from `thin`, and how much wider they are to hide it. */
  far: { share: 0.4, wider: 1.4 },
  /** Metres from the trunk to a guard rail, or to the strip where cars may run without one. Branches go further, over the road. */
  trunk: 0.6,
  /** Metres of road kept clear on the side of a sign, a lamp or a panel of directions, so that they are seen. */
  lookout: { sign: 20, lamp: 4, guide: 45, depth: 4 },
  /** How common each shape is: among the conifers, the trees with leaves, those of an orchard, the bamboos and the bushes. */
  shapes: {
    conifer: { cedar: 3, cedarSlim: 3, cedarOld: 2, cedarFull: 1.5, pine: 1, pineTall: 1 },
    leafy: { oak: 2, oakWide: 1.5, zelkova: 2, beech: 2, maple: 1.5, mapleLow: 1, birch: 1.2 },
    orchard: { mapleLow: 1, oakWide: 1 },
    bamboo: { bamboo: 1, bambooDense: 1 },
    bush: { bush: 1, bushLoose: 1 },
  } satisfies Record<string, Partial<Record<TreeShape, number>>>,
  /** Radius for a height of 1: a cedar, then a round crown. */
  radius: [0.17, 0.27],
}

const STEP = 4 / POINT_SPACING // road points between two looks at its edges
const WIDEST = 40 // metres: no road, with what is kept clear beside it, reaches further
const BANKS = 18 // metres: the banks of a road are not known further
const STRIP = 2.1 // metres open to cars beyond the road without a guard rail
const CELL = 16 // metres: squares where the trees are planted
const CELLS = PLOT / CELL
const THIN = 8 // one look out of so many clears the painted forest
const BUCKET = 10
const YARD = 12 // cleared around the corners of a building
const CROWN = 3 // metres from a trunk to the end of its branches
const OVERHEAD = 4.5 // metres left free under the branches over a road, as the law wants

/** Pure chance, 0 to 1, that depends on a spot only: the forest is the same on every run. */
export function chanceAt(col: number, row: number, salt: number): number {
  let t = Math.imul(col, 0x1f1f1f1f) ^ Math.imul(row, 0x5f356495) ^ Math.imul(salt + 1, 0x6d2b79f5)
  t = Math.imul(t ^ (t >>> 15), 0x2c1b3c6d)
  t = Math.imul(t ^ (t >>> 12), 0x297a2d39)
  return ((t ^ (t >>> 15)) >>> 0) / 4294967296
}

/** A spot of a road, seen by the trees. */
interface Look {
  x: number
  z: number
  dirX: number
  dirZ: number
  /** Metres from there to the closest trunks, on the left and on the right. */
  clear: [number, number]
  track: Track
  index: number
  /** Its number, among all. */
  id: number
}

/** Where trees may start along the roads. */
function lookAlong(tracks: Track[], guides: MapData['guides']): Look[] {
  const { trunk, lookout } = forestSettings
  let id = 0
  return tracks.flatMap((track, road) => {
    const { points } = track
    const open = [new Float32Array(points.length), new Float32Array(points.length)]
    const keepOpen = (at: number, side: number, reach: number) => open[side < 0 ? 0 : 1]!.fill(lookout.depth, Math.max(0, Math.floor(at - reach / POINT_SPACING)), Math.ceil(at + reach / POINT_SPACING))
    for (const { at, side } of track.signs) if (at !== undefined) keepOpen(at, side, lookout.sign)
    for (const { at, side } of track.lamps) keepOpen(at, side, lookout.lamp)
    for (const { at, side, road: on } of guides) if (on === road) keepOpen(at, side, lookout.guide)
    const looks: Look[] = []
    for (let index = 0; index < points.length; index += STEP) {
      const [x, , z] = points[index]!
      const [dirX, dirZ] = track.directionAt(index)
      const clear = [0, 1].map((k) => {
        const [rail, paved] = k ? [track.rightRail[index], track.rightPaved[index]!] : [track.leftRail[index], track.leftPaved[index]!]
        return (rail == null ? paved + STRIP : Math.max(rail, paved)) + Math.max(trunk, open[k]![index]!)
      }) as [number, number]
      looks.push({ x, z, dirX, dirZ, clear, track, index, id: id++ })
    }
    return looks
  })
}

export type ForestData = Pick<MapData, 'guides' | 'buildings' | 'water' | 'streams' | 'pavement' | 'branches' | 'sights'>

const keyOf = (x: number, z: number) => `${Math.floor(x / BUCKET)},${Math.floor(z / BUCKET)}`

/** The trees along the roads, square after square. */
export class Forest {
  readonly material = createFarTreeMaterial()
  private readonly geometry = createFarTree()
  private readonly looks = new Map<string, Look[]>()
  private readonly taken = new Set<string>()
  private readonly isOnWay: (x: number, z: number) => boolean
  private readonly water: MapData['water']
  private readonly place = new Matrix4()

  constructor(tracks: Track[], private readonly terrain: Terrain, { guides, buildings, water, streams, pavement, branches, sights }: ForestData) {
    this.water = water
    for (const look of lookAlong(tracks, guides)) {
      const key = squareOf(look.x, look.z).join()
      const same = this.looks.get(key)
      if (same) same.push(look)
      else this.looks.set(key, [look])
      if (look.id % THIN === 0) terrain.surface.thin(look.x, look.z, forestSettings.distance.reach)
    }
    const { taken } = this
    // No forest between the houses.
    for (const [x, z] of buildings.flatMap(({ outline }) => outline)) {
      for (const dx of [-YARD, 0, YARD]) for (const dz of [-YARD, 0, YARD]) taken.add(keyOf(x + dx, z + dz))
    }
    for (const [ax, az, bx, bz] of streams.flat()) taken.add(keyOf(ax, az)).add(keyOf(bx, bz))
    for (const [x, , z] of pavement.tiles.flatMap(({ points }) => points)) {
      for (const dx of [-CROWN, CROWN]) for (const dz of [-CROWN, CROWN]) taken.add(keyOf(x + dx, z + dz))
    }
    this.isOnWay = findWays({ branches, sights }, CROWN / 2)
  }

  /**
   * The trees of a square, or null without any, once its ground is there. It stops now and then, for the pictures.
   * The first time, the ground learns where they stand: `isKnown` afterwards.
   */
  *plant(col: number, row: number, isKnown = false): Generator<void, InstancedMesh | null> {
    const { groves, distance } = forestSettings
    const { terrain, terrain: { surface } } = this
    const area = { left: col * PLOT, right: (col + 1) * PLOT, top: row * PLOT, bottom: (row + 1) * PLOT }
    const looks = this.looksAround(col, row)
    if (!isKnown) {
      surface.sow(area)
      for (const { id, x, z } of looks) if (id % THIN === 0) surface.thin(x, z, distance.reach, area)
    }
    const trees: Section = { matrices: [], looks: [] }
    // The road seen from each cell. Plain loops here and in `grow`: they run millions of times.
    const seen: (Look[] | undefined)[] = new Array(CELLS * CELLS)
    const around = Math.ceil(distance.reach / CELL)
    for (const look of looks) {
      const [c0, r0] = [Math.floor((look.x - area.left) / CELL), Math.floor((look.z - area.top) / CELL)]
      for (let r = Math.max(0, r0 - around); r <= Math.min(CELLS - 1, r0 + around); r++) {
        const dz = Math.max(area.top + r * CELL - look.z, 0, look.z - (area.top + (r + 1) * CELL))
        for (let c = Math.max(0, c0 - around); c <= Math.min(CELLS - 1, c0 + around); c++) {
          const dx = Math.max(area.left + c * CELL - look.x, 0, look.x - (area.left + (c + 1) * CELL))
          if (dx * dx + dz * dz <= distance.reach ** 2) (seen[r * CELLS + c] ??= []).push(look)
        }
      }
    }
    yield
    for (let i = 0; i < seen.length; i++) {
      const near = seen[i]
      if (!near) continue
      const [x0, z0] = [area.left + (i % CELLS) * CELL, area.top + Math.floor(i / CELLS) * CELL]
      const kind = terrain.vegetation?.at(x0 + CELL / 2, z0 + CELL / 2) ?? 'none'
      // Trees where the map puts a field: a hedge, or a field given back to the forest.
      const grove = groves[kind] ?? (terrain.canopy ? groves.none : undefined)
      if (!grove) continue
      const space = Math.sqrt(10_000 / grove.perHectare)
      for (let c = Math.ceil(x0 / space - 0.5); (c + 0.5) * space < x0 + CELL; c++) {
        for (let r = Math.ceil(z0 / space - 0.5); (r + 0.5) * space < z0 + CELL; r++) this.grow(trees, near, kind, grove, space, c, r, isKnown)
      }
      yield
    }
    if (!isKnown) surface.refresh(area)
    return this.gather(trees, true)
  }

  /** Bushes where the forest stops. A car goes through them. Once the trees of the square, and of those around it, are planted. */
  bushes(col: number, row: number): InstancedMesh | null {
    const { terrain, place } = this
    const bushes: Section = { matrices: [], looks: [] }
    const all = this.looksAround(col, row)
    for (const { id, x, z, dirX, dirZ, clear, track, index } of this.looks.get(`${col},${row}`) ?? []) {
      if (track.isInTunnel(index) || track.isUnder(index)) continue
      for (const side of [-1, 1] as const) {
        const luck = (salt: number) => chanceAt(id, side, salt)
        if (luck(0) * bushSettings.every > STEP * POINT_SPACING) continue
        const height = MathUtils.lerp(bushSettings.height[0]!, bushSettings.height[1]!, luck(1))
        const radius = height * bushSettings.radius
        const lateral = side * (clear[side < 0 ? 0 : 1] + radius + 1.5 * luck(2))
        const [bx, bz] = [x - dirZ * lateral, z + dirX * lateral]
        if (terrain.surface.treesAt(bx, bz) < bushSettings.woods || this.taken.has(keyOf(bx, bz)) || this.isOnWay(bx, bz)) continue
        const isInTheWay = all.some((other) => {
          const [dx, dz] = [bx - other.x, bz - other.z]
          if (Math.abs(dx * other.dirX + dz * other.dirZ) >= 4) return false
          const off = dz * other.dirX - dx * other.dirZ
          return Math.abs(off) < other.clear[off < 0 ? 0 : 1] + 0.8 * radius
        })
        if (isInTheWay) continue
        const ground = track.groundBeside(bx, bz, index)?.height ?? terrain.heightAt(bx, bz)
        if (this.isFlooded(ground)) continue
        const isLeafy = luck(3) < 0.6
        place.makeScale(radius, height, radius).setPosition(bx, ground - 0.15 * height, bz).toArray(bushes.matrices, bushes.matrices.length)
        bushes.looks.push(pick('bush', luck(5)), isLeafy ? 255 : 0, 255 * luck(4), 0)
      }
    }
    return this.gather(bushes, false)
  }

  /** A tree like the others, to prepare the graphics card. */
  createSample(): InstancedMesh {
    return this.gather({ matrices: new Matrix4().toArray(), looks: [0, 0, 0, 0] }, false)!
  }

  /** Spots of the roads in a square and in the 8 around it: none further reaches its trees. */
  private looksAround(col: number, row: number): Look[] {
    return [-1, 0, 1].flatMap((c) => [-1, 0, 1].flatMap((r) => this.looks.get(`${col + c},${row + r}`) ?? []))
  }

  private isFlooded(y: number): boolean {
    return this.water.some(({ level }) => y < level && y > level - 5)
  }

  private gather({ matrices, looks }: Section, isSolid: boolean): InstancedMesh | null {
    if (!matrices.length) return null
    const mesh = new InstancedMesh(this.geometry, this.material, 0)
    mesh.count = matrices.length / 16
    mesh.instanceMatrix = new InstancedBufferAttribute(new Float32Array(matrices), 16)
    mesh.instanceColor = new InstancedBufferAttribute(new Uint8Array(looks), 4, true)
    mesh.renderOrder = 0.5 // hidden by much of the rest, and in front of the ground
    if (isSolid) mesh.userData.solid = 'tree'
    return mesh
  }

  /** One tree of a grove, on the line `col` and the row `row` of its plantation. */
  private grow(trees: Section, near: Look[], kind: Plant, grove: Grove, space: number, col: number, row: number, isKnown: boolean): void {
    const { uneven, distance, far, radius: [slim, wide] } = forestSettings
    const { terrain, place } = this
    const luck = (salt: number) => chanceAt(col, row, salt)
    let x = (col + 0.5 + grove.disorder * (luck(0) - 0.5)) * space
    let z = (row + 0.5 + grove.disorder * (luck(1) - 0.5)) * space
    let measured = 0
    if (terrain.canopy) {
      measured = terrain.canopy.at(x, z)
      if (!measured) return
    } else if (luck(2) > (grove.cover ?? 1)) return
    let best = Infinity
    let closest: Look | undefined
    for (let k = 0; k < near.length; k++) {
      const look = near[k]!
      const gap = (x - look.x) * (x - look.x) + (z - look.z) * (z - look.z)
      if (gap >= best) continue
      best = gap
      closest = look
    }
    const away = Math.sqrt(best)
    if (!closest || away > distance.reach) return
    const share = MathUtils.lerp(1, far.share, MathUtils.smoothstep(away, distance.full, distance.thin))
    if (luck(3) > share) return

    const isLeafy = luck(5) < grove.leafy
    let isRound = isLeafy || kind === 'bamboo'
    if (measured && away < WIDEST) {
      // Leaves over a road: their trunk is beside it. Even among cedars, a high crown that stays green.
      const { dirX, dirZ, clear } = closest
      const lateral = (z - closest.z) * dirX - (x - closest.x) * dirZ
      const push = clear[lateral < 0 ? 0 : 1] + 0.2 - Math.abs(lateral)
      if (push > 0) {
        isRound = true
        x -= Math.sign(lateral) * push * dirZ
        z += Math.sign(lateral) * push * dirX
      }
    }
    if (this.taken.has(keyOf(x, z)) || this.isOnWay(x, z)) return

    const [low, high] = measured ? uneven.map((part) => part * measured) as [number, number] : grove.height
    const height = low + luck(4) * (high - low)
    const radius = height * (isRound ? wide! : slim!) * MathUtils.lerp(1, far.wider, (1 - share) / (1 - far.share))
    const ground = terrain.heightAt(x, z)
    if (this.isFlooded(ground)) return
    // Down to the lowest side of the trunk: on a slope, the tree must not float. Beside a road, its own bank is finer than the terrain.
    const bank = away > BANKS ? ground : closest.track.groundBeside(x, z, closest.index)?.height ?? ground
    const foot = Math.min(ground, bank, terrain.heightAt(x - radius, z), terrain.heightAt(x + radius, z), terrain.heightAt(x, z - radius), terrain.heightAt(x, z + radius)) - 0.5
    if (away < WIDEST) {
      for (let k = 0; k < near.length; k++) {
        const look = near[k]!
        const dx = x - look.x
        const dz = z - look.z
        if (Math.abs(dx * look.dirX + dz * look.dirZ) > 4) continue
        const lateral = dz * look.dirX - dx * look.dirZ
        const clear = look.clear[lateral < 0 ? 0 : 1]
        if (Math.abs(lateral) >= clear + radius) continue
        // Only high branches go over the road. A tree with lower ones, as every cedar, stays further: none may hang in front of a car.
        const { track, index } = look
        const out = (Math.abs(lateral) - (lateral < 0 ? track.leftPaved : track.rightPaved)[index]!) / radius
        const isHigh = isRound && foot + undersideAt(out) * height > track.points[index]![1] + OVERHEAD
        if (!isHigh || Math.abs(lateral) < clear) return
      }
    }
    place.makeScale(radius, height, radius).setPosition(x, foot, z).toArray(trees.matrices, trees.matrices.length)
    const stand = kind === 'bamboo' || kind === 'orchard' ? kind : isRound ? 'leafy' : 'conifer'
    trees.looks.push(pick(stand, luck(7)), isLeafy ? 255 : 0, 255 * luck(6), 0)
    if (!isKnown) terrain.surface.plant(x, z, isLeafy)
  }
}

/** The whole forest at once. */
export function createForest(tracks: Track[], terrain: Terrain, data: ForestData): Group {
  const forest = new Forest(tracks, terrain, data)
  const { originX, originZ, cell, cols, rows } = terrain.layout
  const [[left, top], [right, bottom]] = [squareOf(originX, originZ), squareOf(originX + cols * cell, originZ + rows * cell)]
  const squares = Array.from({ length: (right - left + 1) * (bottom - top + 1) }, (_, i) => [left + (i % (right - left + 1)), top + Math.floor(i / (right - left + 1))] as const)
  const trees = squares.map(([col, row]) => {
    const work = forest.plant(col, row)
    let step = work.next()
    while (!step.done) step = work.next()
    return step.value
  })
  return new Group().add(...[...trees, ...squares.map(([col, row]) => forest.bushes(col, row))].filter((mesh) => mesh !== null))
}

/** A mesh to come: a matrix, then four numbers for each tree. */
interface Section {
  matrices: number[]
  looks: number[]
}

/** Number of one of the shapes of a stand, by chance. */
function pick(stand: keyof typeof forestSettings.shapes, luck: number): number {
  const odds = Object.entries(forestSettings.shapes[stand]) as [TreeShape, number][]
  let left = luck * odds.reduce((sum, [, share]) => sum + share, 0)
  return TREE_SHAPES.indexOf((odds.find(([, share]) => (left -= share) < 0) ?? odds[0]!)[0])
}

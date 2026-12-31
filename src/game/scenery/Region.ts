import { BoxGeometry, BufferAttribute, Group, InstancedMesh, Mesh, type Material, type Object3D } from 'three'
import type { World } from '../physics/World'
import { gather } from '../view/gather'
import type { Area, View } from '../view/View'
import type { Forest } from './forest'
import type { NearTrees } from './plants/NearTrees'
import { PLOT, squareOf, type Plan, type Plot } from './plots'
import type { Terrain } from './terrain'

/** How the scenery is built around the car. Metres. */
export const regionSettings = {
  /** Nothing moves without the scenery up to there. */
  needed: 200,
  /** Built further than it is seen, so that it is never late. */
  ahead: 180,
  /** What was built stays until this much further: driving back and forth builds nothing twice. */
  margin: 320,
  /** Between two looks at what to build. */
  stride: 40,
  /** Squares kept while the map screen goes around. */
  most: 160,
}

const BESIDE = 100 // metres of ground read around a square: the walls and the small roads go out of it

/** A square of the map, `PLOT` metres wide. */
interface Square {
  col: number
  row: number
  plots: Plot[]
  /** Numbers of its sections of guard rail. */
  rails: number[]
  /** Its trees: undefined before they are planted, null without any. */
  trees: InstancedMesh | null | undefined
  /** The ground knows where its trees are, even when they are gone. */
  isKnown: boolean
  /** What takes it away, once it is built. */
  undo: (() => void)[] | null
}

interface Parts {
  terrain: Terrain
  forest: Forest
  plans: Plan[]
  world: World
  /** How far the scenery is seen. */
  distance: number
  /** Without them, only the car feels the scenery. */
  view?: View
  nearTrees?: NearTrees
}

/** Builds the scenery around the car, a little per picture, and frees what is behind. */
export class Region {
  readonly root = new Group()
  private readonly squares = new Map<string, Square>()
  /** Those to build, the closest first. */
  private wanted: Square[] = []
  /** Those with something to free. */
  private readonly used = new Set<Square>()
  private job: Iterator<void> | null = null
  private last = { x: Infinity, z: 0 }

  constructor(private readonly parts: Parts, private readonly settings = regionSettings) {
    this.root.matrixAutoUpdate = false
    for (const plot of parts.plans.flatMap(({ plots }) => plots)) this.at(...squareOf(plot.x, plot.z)).plots.push(plot)
    parts.world.rails.spots.forEach((spot, id) => this.at(...squareOf(...spot)).rails.push(id))
  }

  /**
   * Follows the car, and works for so many milliseconds at most. False while something is missing around it, up to `reach` metres.
   */
  update(x: number, z: number, budget: number, reach = this.settings.needed): boolean {
    if (Math.hypot(x - this.last.x, z - this.last.z) > this.settings.stride) this.aim(x, z)
    this.work(budget)
    return this.wanted.every((square) => square.undo || gapTo(square, x, z) > reach)
  }

  /** Everything around a spot, now. Only with a ground that is already there. */
  settle(x: number, z: number, reach = this.settings.needed): void {
    while (!this.update(x, z, Infinity, reach));
  }

  /** Works for the map screen: true once an area is built. */
  show({ left, right, top, bottom }: Area, budget: number): boolean {
    const [[c0, r0], [c1, r1]] = [squareOf(left, top), squareOf(right, bottom)]
    const area: Square[] = []
    for (let col = c0; col <= c1; col++) for (let row = r0; row <= r1; row++) area.push(this.at(col, row))
    this.wanted = area.filter(({ undo }) => !undo)
    this.last.x = Infinity // the car asks again for its own surroundings
    const isGround = this.parts.terrain.need(left, top, right, bottom)
    this.work(budget)
    const isReady = isGround && area.every(({ undo }) => undo)
    if (isReady && this.used.size > this.settings.most) this.free((square) => gapTo(square, (left + right) / 2, (top + bottom) / 2) > PLOT * 4)
    return isReady
  }

  /** A sample of everything it may build, to prepare the graphics card. */
  createSamples(): Group {
    const { plans, forest, world } = this.parts
    const shape = new BoxGeometry()
    shape.setAttribute('color', new BufferAttribute(new Float32Array(3 * shape.getAttribute('position').count), 3))
    const all = (pick: (plan: Plan) => Material[] | undefined) => new Set(plans.flatMap((plan) => pick(plan) ?? []))
    return new Group().add(
      ...[...all(({ materials }) => materials), ...world.rails.materials].map((material) => new Mesh(shape, material)),
      ...[...all(({ instanced }) => instanced)].map((material) => new InstancedMesh(shape, material, 1)),
      forest.createSample(),
    )
  }

  private at(col: number, row: number): Square {
    const key = `${col},${row}`
    let square = this.squares.get(key)
    if (!square) this.squares.set(key, (square = { col, row, plots: [], rails: [], trees: undefined, isKnown: false, undo: null }))
    return square
  }

  private aim(x: number, z: number): void {
    this.last = { x, z }
    const { ahead, margin } = this.settings
    const reach = this.parts.distance + ahead
    const [[c0, r0], [c1, r1]] = [squareOf(x - reach, z - reach), squareOf(x + reach, z + reach)]
    const gaps = new Map<Square, number>()
    for (let col = c0; col <= c1; col++) {
      for (let row = r0; row <= r1; row++) {
        const square = this.at(col, row)
        const gap = gapTo(square, x, z)
        if (gap <= reach) gaps.set(square, gap)
      }
    }
    this.wanted = [...gaps.keys()].filter(({ undo }) => !undo).sort((a, b) => gaps.get(a)! - gaps.get(b)!)
    this.free((square) => gapTo(square, x, z) > reach + margin)
    // On its way before it is needed.
    const far = reach + margin + PLOT
    this.parts.terrain.need(x - far, z - far, x + far, z + far)
  }

  private work(budget: number): void {
    const end = performance.now() + budget
    do {
      this.job ??= this.next()
      if (!this.job) return
      if (this.job.next().done) this.job = null
    } while (performance.now() < end)
  }

  /** The next thing to do: plant around the closest square that is missing, then build it. */
  private next(): Iterator<void> | null {
    for (const square of this.wanted) {
      if (square.undo) continue
      const bare = this.around(square).filter(({ trees }) => trees === undefined)
      if (!bare.length) return this.build(square)
      const ready = bare.find((one) => this.hasGround(one))
      if (ready) return this.plant(ready)
    }
    return null
  }

  private around({ col, row }: Square): Square[] {
    return [0, -1, 1].flatMap((c) => [0, -1, 1].map((r) => this.at(col + c, row + r)))
  }

  private hasGround({ col, row }: Square): boolean {
    return this.parts.terrain.need(col * PLOT - BESIDE, row * PLOT - BESIDE, (col + 1) * PLOT + BESIDE, (row + 1) * PLOT + BESIDE)
  }

  private *plant(square: Square): Generator<void> {
    square.trees = yield* this.parts.forest.plant(square.col, square.row, square.isKnown)
    square.isKnown = true
    this.used.add(square)
  }

  private *build(square: Square): Generator<void> {
    const { forest, world, view, nearTrees } = this.parts
    const undo: (() => void)[] = []
    const put = (object: Object3D) => {
      this.root.add(object)
      if (view) undo.push(view.add(object))
      undo.push(() => object.removeFromParent())
    }
    // The bushes are there only while the square is; its trees may have been planted for its neighbours.
    const { trees } = square
    const bushes = forest.bushes(square.col, square.row)
    if (trees) undo.push(world.add(trees))
    for (const plants of [trees, bushes]) {
      if (!plants) continue
      if (nearTrees) undo.push(nearTrees.add(plants))
      put(plants)
    }
    if (bushes) undo.push(() => bushes.dispose())
    yield
    const objects: Object3D[] = []
    for (const plot of square.plots) {
      for (const object of plot.build()) {
        objects.push(object)
        yield
      }
    }
    for (const object of objects) {
      if (!object.userData.solid) continue
      undo.push(world.add(object))
      yield
    }
    for (const id of square.rails) {
      const mesh = world.rails.raise(id)
      if (view) undo.push(view.add(mesh))
      undo.push(() => world.rails.lower(id))
      yield
    }
    if (view) {
      for (const object of gather(objects)) {
        put(object)
        if (object instanceof InstancedMesh) undo.push(() => object.dispose())
        yield
      }
    }
    square.undo = undo
    this.used.add(square)
  }

  private free(isFar: (square: Square) => boolean): void {
    for (const square of this.used) {
      if (!isFar(square)) continue
      square.undo?.forEach((undo) => undo())
      square.undo = null
      // A neighbour that stays only needs to know where they were.
      square.trees?.dispose()
      square.trees = undefined
      this.used.delete(square)
    }
  }
}

function gapTo({ col, row }: Square, x: number, z: number): number {
  return Math.hypot(Math.max(col * PLOT - x, 0, x - (col + 1) * PLOT), Math.max(row * PLOT - z, 0, z - (row + 1) * PLOT))
}

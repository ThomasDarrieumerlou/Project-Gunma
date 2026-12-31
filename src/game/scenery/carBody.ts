import { BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, DoubleSide, LatheGeometry, MathUtils, Mesh, MeshStandardMaterial, Vector2, Vector3, type Object3D } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { CABIN } from '../physics/chassis'
import type { VehicleSpec } from '../vehicles/spec'

const { clamp, lerp } = MathUtils
type Point = readonly [x: number, y: number, z: number]
type Side = -1 | 1

const ARCH = 0.05 // free space around the wheels
const SKIN = 0.007 // what is drawn on a panel stands out by this much: less, and it flickers from afar
const END = 0.02 // the panels stop before the bumpers and the lamps, that make the full length
/** Half width of the body along the car, as a share of the whole: the flares around the wheels go further. */
const PLAN = [[0, 0.88], [0.05, 0.93], [0.16, 0.955], [0.8, 0.955], [0.94, 0.94], [1, 0.9]] as const
/** Across half a car, from the sill to the middle: share of the half width, then share of the height from the sill to the top. */
const SECTION = [[0.93, 0], [0.98, 0.16], [1, 0.5], [0.985, 0.8], [0.955, 0.94], [0.9, 1], [0.45, 1], [0, 1]] as const
const FLARE = { from: 0.075, lip: 0.02 } // metres: how far it goes around the arch, and how thick it is at its edge
const TOP = 0.76 // width of the roof, as a share of the bottom of the windows
const HOOD = { from: 0.035, to: 0.28, width: 0.8, lift: 0.014, bulge: 0.022 }
const DOOR = { from: 0.335, to: 0.655 }

export interface BodyMaterials {
  paint: MeshStandardMaterial
  trim: MeshStandardMaterial
  glass: MeshStandardMaterial
  chrome: MeshStandardMaterial
}

/** Height or width between the points of a line, at `at`. */
function along(line: readonly (readonly [number, number])[], at: number): number {
  const next = clamp(line.findIndex(([x]) => x >= at), 1, line.length - 1)
  const [[x0, y0], [x1, y1]] = [line[next - 1]!, line[next]!]
  return lerp(y0, y1, clamp((at - x0) / (x1 - x0), 0, 1))
}

/** Gathers the panels of a car, then makes a single mesh for each material of each part: a car costs few draw calls. */
export class CarBody {
  private readonly triangles = new Map<Object3D, Map<MeshStandardMaterial, number[]>>()

  constructor(
    private readonly spec: VehicleSpec,
    private readonly materials: BodyMaterials,
    private readonly root: Object3D,
  ) {}

  /** Everything but the lamps. The parts that can come off go to their own group. */
  build(parts: { hood: Object3D; frontBumper: Object3D; rearBumper: Object3D; wing: Object3D | null }): void {
    this.addShell()
    this.addCabin()
    this.addHood(parts.hood)
    for (const side of [-1, 1] as const) this.addFlank(side)
    this.addFace()
    this.addTail()
    this.addBumper(parts.frontBumper, -1)
    this.addBumper(parts.rearBumper, 1)
    if (parts.wing) this.addWing(parts.wing)
    for (const [parent, byMaterial] of this.triangles) {
      for (const [material, corners] of byMaterial) {
        const geometry = new BufferGeometry()
        geometry.setAttribute('position', new BufferAttribute(Float32Array.from(corners), 3))
        geometry.computeVertexNormals()
        parent.add(new Mesh(geometry, material))
      }
    }
  }

  private zAt(share: number): number {
    return (share - 0.5) * (this.spec.dimensions.length - 2 * END)
  }

  private shareAt(z: number): number {
    return z / (this.spec.dimensions.length - 2 * END) + 0.5
  }

  /** Top of the body. */
  private topAt(share: number): number {
    return along(this.spec.look.body, share) * this.spec.dimensions.height
  }

  /** Half a slice of the body, from the sill to the middle, cut around the wheels. */
  private sliceAt(z: number): [x: number, y: number][] {
    const { width, wheelbase, wheelRadius, groundClearance } = this.spec.dimensions
    const share = this.shareAt(z)
    const [half, top] = [(along(PLAN, share) * width) / 2, this.topAt(share)]
    const radius = wheelRadius + ARCH
    const off = Math.abs(Math.abs(z) - wheelbase / 2)
    const arch = off < radius ? wheelRadius + Math.sqrt(radius ** 2 - off ** 2) : 0
    return SECTION.map(([out, up]) => [out * half, Math.max(lerp(groundClearance, top, up), Math.min(arch, top - 0.03))])
  }

  /** Where the side of the body is, at a height. */
  private sideAt(z: number, y: number): number {
    const half = (along(PLAN, this.shareAt(z)) * this.spec.dimensions.width) / 2
    const { groundClearance } = this.spec.dimensions
    const up = (y - groundClearance) / (this.topAt(this.shareAt(z)) - groundClearance)
    return half * along(SECTION.slice(0, 6).map(([out, at]) => [at, out] as const), up)
  }

  private addShell(): void {
    const { paint, trim } = this.materials
    const { wheelbase, wheelRadius, trackWidth, tyreWidth, groundClearance, length, height } = this.spec.dimensions
    const radius = wheelRadius + ARCH
    const stops = new Set<number>()
    for (let i = 0; i <= 24; i++) stops.add(this.zAt(i / 24))
    for (const [share] of [...PLAN, ...this.spec.look.body]) stops.add(this.zAt(share))
    for (const end of [-1, 1]) {
      const middle = (end * wheelbase) / 2
      for (const z of [...stops]) if (Math.abs(z - middle) < radius + 0.03) stops.delete(z)
      for (let i = 0; i <= 14; i++) stops.add(middle - radius * Math.cos((Math.PI * i) / 14))
      for (const side of [-1, 1]) stops.add(middle + side * (radius + 0.001))
    }
    const slices = [...stops].sort((a, b) => a - b).map((z) => ({ z, slice: this.sliceAt(z) }))
    for (const side of [-1, 1] as const) {
      const rows = slices.map(({ z, slice }) => slice.map(([x, y]): Point => [side * x, y, z]))
      this.addGrid(rows, paint)
      for (const row of [rows[0]!, rows.at(-1)!]) this.addGrid([row, row.map(([, y, z]): Point => [0, y, z])], paint) // both ends
    }
    // Between the wheels, and around them.
    const floor = groundClearance + 0.05
    const top = Math.min(...this.spec.look.body.map(([, up]) => up)) * height
    const inner = trackWidth - tyreWidth - 0.25
    this.addBox([inner, top - floor, length * 0.94], [0, (top + floor) / 2, 0], trim)
    for (const end of [-1, 1]) {
      for (const side of [-1, 1]) {
        const ring = Array.from({ length: 11 }, (_, i) => {
          const angle = (Math.PI * i) / 10
          return [(end * wheelbase) / 2 - radius * Math.cos(angle), wheelRadius + radius * Math.sin(angle)] as const
        })
        const liner = [inner / 2, trackWidth / 2 + tyreWidth / 2 - 0.03].map((x) => ring.map(([z, y]): Point => [side * x, y, z]))
        this.addGrid(liner, trim, this.root, true)
      }
    }
  }

  /** Spot on the side of the cabin. */
  private windowAt(share: number, y: number): number {
    const { cabin } = this.spec.look
    const { width, height } = this.spec.dimensions
    const [low, high] = [this.topAt(share) - 0.01, cabin[1]![1] * height]
    return ((width * CABIN) / 2) * lerp(1, TOP, clamp((y - low) / (high - low), 0, 1))
  }

  /** Windows all around, then what holds the roof: painted pillars laid over the glass. */
  private addCabin(): void {
    const { paint, trim, glass } = this.materials
    const { height } = this.spec.dimensions
    const [[a0, y0], [a1, y1], [a2, y2], [a3, y3]] = this.spec.look.cabin.map(([at, up]) => [at, up * height]) as [number, number][] as [[number, number], [number, number], [number, number], [number, number]]
    const spot = (side: number, share: number, y: number, out = 0): Point => [side * (this.windowAt(share, y) + out), y, this.zAt(share)]
    const [low0, low3] = [y0 - 0.02, y3 - 0.02]
    const steps = [0, 0.25, 0.5, 0.75, 1] // the same on the glass and on the pillars, or one would show through the other
    this.addGrid([-1, 1].map((side) => steps.map((t) => spot(side, lerp(a0, a1, t), lerp(low0, y1, t)))), glass)
    this.addGrid([-1, 1].map((side) => steps.map((t) => spot(side, lerp(a3, a2, t), lerp(low3, y2, t)))), glass)
    // Its top and its bottom, at each share of the way to the rear.
    const upper = (share: number) => (share < a1 ? lerp(low0, y1, (share - a0) / (a1 - a0)) : share > a2 ? lerp(y2, low3, (share - a2) / (a3 - a2)) : y1)
    const lower = (share: number) => Math.min(upper(share), this.topAt(share) - 0.02)
    const shares = [...steps.map((t) => lerp(a0, a1, t)), lerp(a1, a2, 0.5), ...steps.map((t) => lerp(a2, a3, t))]
    for (const side of [-1, 1]) {
      this.addGrid([shares.map((at) => spot(side, at, lower(at))), shares.map((at) => spot(side, at, upper(at)))], glass)
      const band = (from: Point[], to: Point[], material: MeshStandardMaterial) => this.addGrid([from, to], material)
      const lean = (t: number, first: number, second: number, yFirst: number, ySecond: number, shift: number) => {
        const share = lerp(first, second, t)
        return spot(side, share + shift, lerp(yFirst, ySecond, t) - (shift ? 0.012 : 0), 2 * SKIN)
      }
      // Around the windscreen, seen from the side then from the front.
      band(steps.map((t) => lean(t, a0, a1, low0, y1, 0)), steps.map((t) => lean(t, a0, a1, low0, y1, 0.018)), paint)
      const screen = (first: number, second: number, yFirst: number, ySecond: number, wide: number) => steps.map((t): Point => {
        const [x, y, z] = lean(t, first, second, yFirst, ySecond, 0)
        return [x - side * wide, y + 2 * SKIN, z + Math.sign(first - 0.5) * 2 * SKIN]
      })
      band(screen(a0, a1, low0, y1, 0), screen(a0, a1, low0, y1, 0.045), paint)
      band(screen(a3, a2, low3, y2, 0), screen(a3, a2, low3, y2, 0.07), paint)
      // A wide rear pillar with three slits, and a thin dark one behind the door.
      const wide = (t: number, back: boolean) => {
        const y = lerp(low3, y2, t)
        return spot(side, back ? lerp(a3, a2, t) : lerp(a3 - 0.115, a2 - 0.02, t), y, SKIN)
      }
      band(steps.map((t) => wide(t, false)), steps.map((t) => wide(t, true)), paint)
      for (const t of [0.42, 0.54, 0.66]) {
        const at = (share: number, up: number): Point => spot(side, share, lerp(low3, y2, up), 2 * SKIN)
        const [front, back] = [lerp(a3 - 0.115, a2 - 0.02, t) + 0.018, lerp(a3, a2, t) - 0.022]
        band([at(front, t), at(back, t)], [at(front, t + 0.055), at(back, t + 0.055)], trim)
      }
      const post = (share: number, y: number) => spot(side, share, y, SKIN)
      band([post(DOOR.to - 0.012, lower(DOOR.to)), post(DOOR.to - 0.02, y1)], [post(DOOR.to + 0.008, lower(DOOR.to)), post(DOOR.to - 0.002, y1)], trim)
      // The gutter above the windows, and the seal under them.
      this.addGrid([[spot(side, a1, y1 - 0.03, 2 * SKIN), spot(side, a2, y2 - 0.03, 2 * SKIN)], [spot(side, a1 - 0.004, y1 + 0.004, 2 * SKIN), spot(side, a2 + 0.004, y2 + 0.004, 2 * SKIN)], [spot(side, a1 - 0.004, y1 + 0.004), spot(side, a2 + 0.004, y2 + 0.004)]], paint)
      const sill = shares.slice(1, 7)
      band(sill.map((at) => spot(side, at, lower(at) + 0.018, 3 * SKIN)), sill.map((at) => spot(side, at, lower(at) + 0.045, 3 * SKIN)), trim)
    }
    // The roof, a little domed: its middle is the top of the car.
    const across = [-1, -0.75, -0.4, 0, 0.4, 0.75, 1]
    const rows = [[a1 - 0.006, 0], [lerp(a1, a2, 0.12), 0.7], [lerp(a1, a2, 0.4), 1], [lerp(a1, a2, 0.7), 0.95], [lerp(a1, a2, 0.92), 0.6], [a2 + 0.006, 0]] as const
    this.addGrid(rows.map(([share, dome]) => across.map((u): Point => [u * this.windowAt(share, y1), y1 + 0.001 + (height - y1 - 0.001) * dome * (1 - u ** 4), this.zAt(share)])), paint)
    // Wipers at rest.
    for (const x of [-0.42, 0.12]) this.addStrip([x, y0 + 0.012, this.zAt(a0) - 0.012], [x + 0.46, y0 + 0.03, this.zAt(a0) + 0.012], 0.014, trim)
  }

  /** Lies on the body, with the dark engine bay under it. */
  private addHood(parent: Object3D): void {
    const { paint, trim } = this.materials
    const { width } = this.spec.dimensions
    const { from, to, lift, bulge } = HOOD
    const half = (width * HOOD.width) / 2
    const steps = Array.from({ length: 6 }, (_, i) => lerp(from, to, i / 5))
    const across = [-1, -0.985, -0.5, -0.47, 0, 0.47, 0.5, 0.985, 1] // steep sides: the light stays even on the flat of the metal
    const row = (share: number, i: number) => across.map((u): Point => {
      const raised = Math.abs(u) < 0.5 && i ? bulge : 0
      return [u * half * lerp(0.93, 1, i / 5), this.topAt(share) + (Math.abs(u) === 1 ? SKIN / 2 : lift) + raised, this.zAt(share)]
    })
    this.addGrid(steps.map(row), paint, parent)
    this.addGrid(steps.map((share) => [-1, 0, 1].map((u): Point => [u * half * 1.012, this.topAt(share) + SKIN / 3, this.zAt(share)])), trim)
    // Two vents.
    for (const side of [-1, 1]) {
      for (const share of [0.19, 0.205, 0.22]) this.addBox([0.2, 0.02, 0.026], [side * half * 0.74, this.topAt(share) + lift + 0.003, this.zAt(share)], trim, parent)
    }
  }

  /** Flares, gaps around the door, handle, mirror, and a dark strip along the side. */
  private addFlank(side: Side): void {
    const { paint, trim } = this.materials
    const { width, wheelbase, wheelRadius, groundClearance } = this.spec.dimensions
    const on = (z: number, y: number, out = SKIN): Point => [side * (this.sideAt(z, y) + out), y, z]
    const radius = wheelRadius + ARCH
    for (const end of [-1, 1]) {
      const middle = (end * wheelbase) / 2
      const ring = (reach: number, xOf: (z: number, y: number) => number) => Array.from({ length: 15 }, (_, i): Point => {
        const angle = lerp(-0.12, Math.PI + 0.12, i / 14)
        const [z, y] = [middle - reach * Math.cos(angle), wheelRadius + reach * Math.sin(angle)]
        return [side * xOf(z, y), y, z]
      })
      const lip = ring(radius, () => width / 2)
      const edge = ring(radius + FLARE.lip, () => width / 2)
      this.addGrid([ring(radius, (z, y) => this.sideAt(z, y) - 0.05), lip], trim, this.root, true)
      this.addGrid([lip, edge, ring(radius + FLARE.from, (z, y) => this.sideAt(z, y) - 0.002)], paint)
    }
    // The door: a thin gap that follows the panel.
    const [front, back] = [this.zAt(DOOR.from), this.zAt(DOOR.to)]
    const topAt = (z: number) => this.topAt(this.shareAt(z)) - 0.03
    const low = groundClearance + 0.14
    const gap = 0.009
    for (const [z, slant] of [[front, 0.05], [back, -0.04]] as const) {
      const heights = [0, 0.25, 0.5, 0.75, 1].map((t) => lerp(low, topAt(z), t))
      const line = (shift: number) => heights.map((y, i) => on(z + shift + slant * (1 - i / 4), y))
      this.addGrid([line(0), line(gap)], trim)
    }
    const run = [0, 0.25, 0.5, 0.75, 1].map((t) => lerp(front + 0.05, back - 0.04, t))
    this.addGrid([run.map((z) => on(z, low)), run.map((z) => on(z, low + gap))], trim)
    const stops = Array.from({ length: 9 }, (_, i) => lerp(-wheelbase / 2 + radius + 0.1, wheelbase / 2 - radius - 0.1, i / 8))
    // Rubbing strip, then the sill.
    this.addGrid([0.475, 0.485, 0.525, 0.535].map((y, i) => stops.map((z) => on(z, y, i % 3 ? 0.014 : 0))), trim)
    this.addGrid([groundClearance - 0.015, groundClearance + 0.02, groundClearance + 0.1].map((y, i) => stops.map((z): Point => [side * (this.sideAt(z, groundClearance + 0.1) + [0.005, 0.02, 0.002][i]!), y, z])), trim)
    this.addBox([0.022, 0.03, 0.15], [side * (this.sideAt(back, topAt(back) - 0.1) + 0.006), topAt(back) - 0.1, back - 0.16], trim)
    // The mirror, on the corner of the window. It stays within the width of the car.
    const share = DOOR.from + 0.012
    const foot = this.topAt(share)
    this.addBox([0.1, 0.03, 0.06], [side * (width / 2 - 0.13), foot + 0.045, this.zAt(share)], trim)
    this.addBox([0.15, 0.11, 0.1], [side * (width / 2 - 0.08), foot + 0.1, this.zAt(share)], paint)
    this.addBox([0.125, 0.085, 0.006], [side * (width / 2 - 0.08), foot + 0.1, this.zAt(share) + 0.052], this.materials.chrome)
  }

  /** A dark frame around each headlight, and the grille on its own between them. */
  private addFace(): void {
    const { trim, chrome } = this.materials
    const { width, length } = this.spec.dimensions
    const [y, z] = [this.topAt(0) - 0.105, -length / 2 + 0.03]
    for (const side of [-1, 1]) this.addBox([width * 0.26, 0.15, 0.04], [side * width * 0.325, y, z], trim)
    this.addBox([width * 0.27, 0.1, 0.04], [0, y - 0.015, z], trim)
    for (const up of [-0.03, 0, 0.03]) this.addBox([width * 0.24, 0.008, 0.012], [0, y - 0.015 + up, z - 0.022], chrome)
  }

  /** A dark panel behind the rear lights, and the plate between them. */
  private addTail(): void {
    const { trim, chrome } = this.materials
    const { width, length } = this.spec.dimensions
    const [y, z] = [this.topAt(1) - 0.13, length / 2 - 0.03]
    this.addBox([width * 0.86, 0.2, 0.04], [0, y, z], trim)
    this.addBox([0.33, 0.13, 0.012], [0, y, z + 0.024], chrome)
  }

  /** `end`: -1 in front, 1 behind. Seen from above, its corners are cut and it goes around to the wheels. */
  private addBumper(parent: Object3D, end: Side): void {
    const { paint, trim } = this.materials
    const { width, length, wheelbase, wheelRadius, groundClearance } = this.spec.dimensions
    const face = (end * length) / 2
    const arch = (end * wheelbase) / 2 + end * (wheelRadius + ARCH + FLARE.from + 0.01)
    const wrap = (inset: number): [x: number, z: number][] => {
      const half = width / 2 - 0.012 - inset
      return [[-half, arch], [-half, face - end * 0.16], [-half + 0.1, face - end * (0.045 + inset)], [-0.45, face - end * inset], [0, face - end * inset], [0.45, face - end * inset], [half - 0.1, face - end * (0.045 + inset)], [half, face - end * 0.16], [half, arch]]
    }
    const low = groundClearance + 0.03
    const rows = ([[low - 0.03, 0.06], [low, 0.02], [low + 0.13, 0.012], [low + 0.15, 0], [low + 0.24, 0], [low + 0.26, 0.02], [low + 0.265, 0.09]] as const).map(([y, inset]) => wrap(inset).map(([x, z]): Point => [x, y, z]))
    this.addGrid(rows.slice(0, 3), trim, parent)
    this.addGrid(rows.slice(2), paint, parent)
    const box = (size: Point, x: number, y: number, material: MeshStandardMaterial) => this.addBox(size, [x, y, face - end * size[2] / 2 + end * 0.0005], material, parent)
    box([width * 0.8, 0.028, 0.03], 0, low + 0.195, trim)
    if (end < 0) box([width * 0.42, 0.07, 0.025], 0, low + 0.06, this.materials.glass)
  }

  /** A blade on two feet, with a small lip under it. */
  private addWing(parent: Object3D): void {
    const { paint, trim } = this.materials
    const { width, length } = this.spec.dimensions
    const deck = this.topAt(0.96)
    const back = length / 2 - 0.05
    const half = width * 0.41
    const blade = ([[0, 0.1], [0.05, 0.128], [0.16, 0.14], [0.27, 0.158], [0.275, 0.14], [0.16, 0.115], [0.05, 0.105], [0, 0.1]] as const).map(([z, y]) => [-1, -0.88, 0, 0.88, 1].map((u): Point => [u * half, deck + y - (Math.abs(u) === 1 ? 0.045 : 0), back - 0.275 + z]))
    this.addGrid(blade, paint, parent, true)
    for (const side of [-1, 1]) this.addBox([0.035, 0.12, 0.15], [side * half * 0.8, deck + 0.055, back - 0.13], trim, parent)
  }

  /** Quads between rows of points. Each triangle looks away from the middle of the car, or both ways. */
  private addGrid(rows: readonly (readonly Point[])[], material: MeshStandardMaterial, parent: Object3D = this.root, isDouble = false): void {
    const list = this.listOf(material, parent)
    const { length, height } = this.spec.dimensions
    const [a, b, c, normal, middle] = [new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3()]
    const add = (p: Point, q: Point, r: Point) => {
      a.set(...p)
      b.set(...q)
      c.set(...r)
      normal.subVectors(b, a).cross(middle.subVectors(c, a))
      if (normal.lengthSq() < 1e-12) return
      middle.copy(a).add(b).add(c).divideScalar(3)
      const isInwards = normal.x * middle.x + normal.y * (middle.y - 0.4 * height) + normal.z * (middle.z - clamp(middle.z, -0.38 * length, 0.38 * length)) < 0
      if (isDouble || !isInwards) list.push(...p, ...q, ...r)
      if (isDouble || isInwards) list.push(...p, ...r, ...q)
    }
    for (let i = 1; i < rows.length; i++) {
      for (let k = 1; k < rows[i]!.length; k++) {
        const [p, q, r, s] = [rows[i - 1]![k - 1]!, rows[i - 1]![k]!, rows[i]![k]!, rows[i]![k - 1]!]
        add(p, q, r)
        add(p, r, s)
      }
    }
  }

  private addBox(size: Point, at: Point, material: MeshStandardMaterial, parent: Object3D = this.root): void {
    const box = new BoxGeometry(...size).translate(...at).toNonIndexed()
    this.listOf(material, parent).push(...(box.getAttribute('position').array as Float32Array))
  }

  /** A thin bar from one point to another. */
  private addStrip(from: Point, to: Point, thick: number, material: MeshStandardMaterial): void {
    const [a, b] = [new Vector3(...from), new Vector3(...to)]
    const box = new BoxGeometry(thick, thick, a.distanceTo(b)).lookAt(b.clone().sub(a)).translate(...a.add(b).multiplyScalar(0.5).toArray()).toNonIndexed()
    this.listOf(material, this.root).push(...(box.getAttribute('position').array as Float32Array))
  }

  private listOf(material: MeshStandardMaterial, parent: Object3D): number[] {
    let byMaterial = this.triangles.get(parent)
    if (!byMaterial) this.triangles.set(parent, (byMaterial = new Map()))
    let list = byMaterial.get(material)
    if (!list) byMaterial.set(material, (list = []))
    return list
  }
}

const RIM = 0.7 // as a share of the wheel
const SPOKES = 8

/** A hollow tyre, the metal inside it, and the brake disc seen between the spokes. The axle is along x. */
export function createWheel(radius: number, width: number, disc: number): { tyre: BufferGeometry; rim: BufferGeometry; disc: BufferGeometry } {
  const [half, inner] = [width / 2, radius * RIM]
  const lathe = (points: [number, number][]) => new LatheGeometry(points.map(([out, x]) => new Vector2(out, x)), 32).rotateZ(Math.PI / 2)
  const tyre = lathe([[inner, 0.012 - half], [radius * 0.8, -half], [radius * 0.94, 0.004 - half], [radius, 0.022 - half], [radius, half - 0.022], [radius * 0.94, half - 0.004], [radius * 0.8, half], [inner, half - 0.012]])
  const metal: BufferGeometry[] = [lathe([[inner, half - 0.012], [inner * 0.95, half - 0.008], [inner * 0.92, half - 0.05], [inner * 0.92, 0.05 - half], [inner * 0.95, 0.008 - half], [inner, 0.012 - half]])]
  for (const side of [-1, 1]) {
    const x = side * (half - 0.03)
    metal.push(new CylinderGeometry(inner * 0.24, inner * 0.27, 0.04, 16).rotateZ(-side * (Math.PI / 2)).translate(x, 0, 0))
    for (let i = 0; i < SPOKES; i++) metal.push(new BoxGeometry(0.028, inner * 0.78, inner * 0.17).translate(0, inner * 0.56, 0).rotateX((2 * Math.PI * i) / SPOKES).translate(x, 0, 0))
  }
  return { tyre, rim: mergeGeometries(metal)!, disc: new CylinderGeometry(radius * disc, radius * disc, width - 0.11, 24).rotateZ(Math.PI / 2) }
}

export const createRimMaterial = () => new MeshStandardMaterial({ color: 0xc8ccd0, roughness: 0.4, metalness: 0.6, side: DoubleSide })

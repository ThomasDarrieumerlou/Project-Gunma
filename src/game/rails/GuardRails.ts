import type JoltModule from 'jolt-physics'
import { BufferAttribute, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, Matrix4, Mesh, MeshLambertMaterial, Quaternion, Vector3 } from 'three'
import type { World } from '../physics/World'
import type { Ram, Yielding } from '../physics/yielding'
import { createReflector, LEFT_REFLECTOR, RIGHT_REFLECTOR } from '../scenery/reflectors'
import { POINT_SPACING, type RailKind, type RoadSide, type Track } from '../track'
import { Debris } from './Debris'
import { railSpecs, REFLECTORS, type RailSpec } from './settings'

const BEAM = 4 / POINT_SPACING // road points from a post to the next
const SECTION = 25 * BEAM // road points drawn and rebuilt together
const REACH = 600 // metres: further, a beam is thinner than a dot
const OFFSET = 0.15 // metres from the edge of the road to the beam
const LEAN = 1.1 // radians per metre pushed
const [MAX_LEAN, KNOCKED_DOWN] = [0.9, 1.35] // radians
const PLATE = { from: 0.4, to: 0.8, length: 0.55, out: 0.3 } // of the end of a beam, metres
const BLOCK: [number, number, number] = [0.5, 0.4, 0.95] // metres, of concrete, where cables are held
const REFLECTOR = { size: 0.15, apart: 0.03 }
const SOLID = [-0.3, 1] as const // taller than drawn, down to the road: a car does not slip under
const END_ON = 0.5 // cosine: from there, the car hits the end of a rail rather than its side

/** What a rail follows. */
type Path = Pick<Track, 'pointAt' | 'directionAt'>

/** Points a metre apart, away from any road. */
function createPath(points: [x: number, y: number, z: number][]): Path {
  const directionAt = (i: number): [number, number] => {
    const [ax, , az] = points[Math.max(0, i - 1)]!
    const [bx, , bz] = points[Math.min(points.length - 1, i + 1)]!
    const size = Math.hypot(bx - ax, bz - az)
    return [(bx - ax) / size, (bz - az) / size]
  }
  return {
    directionAt,
    pointAt: (i, offset, height) => {
      const [x, y, z] = points[i]!
      const [dirX, dirZ] = directionAt(i)
      return [x - dirZ * offset, y + height, z + dirX * offset]
    },
  }
}

/** One side of one road, or a rail of its own. */
interface Line {
  /** Of the rail at each point. */
  specs: (RailSpec | null)[]
  track: Path
  side: RoadSide['side']
  /** At each road point: metres from the centre line, or null without a rail. */
  offsets: (number | null)[]
  /** Metres each point was pushed away from the road, negative towards it. */
  pushed: Float32Array
  /** Beams that are gone, by number: the one of point i is i / BEAM, rounded down. */
  broken: Set<number>
  sections: Section[]
}

interface Section {
  line: Line
  spec: RailSpec
  from: number
  to: number
  mesh: Mesh
  /** Its number, for the physics engine. */
  id: number
  body: JoltModule.BodyID | null
  /** Changed since it was last drawn. */
  isStale: boolean
}

/** Every guard rail: how it is drawn, how it stops a car, and what is left of it after a hit. */
export class GuardRails implements Yielding {
  /** The rails themselves. What breaks off is in `debris`. */
  readonly fixed = new Group()
  readonly debris: Debris
  private readonly sections: Section[] = []
  /** Those that are drawn and stop a car. */
  private readonly raised = new Set<Section>()
  /** Painted corner by corner: one drawing for a rail and its posts. */
  readonly materials = [new MeshLambertMaterial({ vertexColors: true, side: DoubleSide, dithering: true }), createReflector()]

  constructor(
    private readonly world: World,
    tracks: Track[],
    /** Rails away from the roads, with the cars on their right. */
    paths: [x: number, y: number, z: number][][] = [],
    specs: Record<RailKind, RailSpec> = railSpecs,
  ) {
    this.debris = new Debris(world, BEAM * POINT_SPACING * 0.98)
    for (const track of tracks) {
      for (const side of [-1, 1] as const) {
        const offsets = (side < 0 ? track.leftRail : track.rightRail).map((offset, i) => (track.isInTunnel(i) ? null : offset))
        this.addLine(track, side, offsets, track.railKinds(side).map((kind) => kind && specs[kind]))
      }
    }
    for (const points of paths) this.addLine(createPath(points), -1, points.map(() => 0), points.map(() => specs.beam))
  }

  /** Where each section stands, in the order of their numbers. */
  get spots(): [x: number, z: number][] {
    return this.sections.map(({ line, from, to }) => {
      const [x, , z] = line.track.pointAt((from + to) >> 1, 0, 0)
      return [x, z]
    })
  }

  /** Puts a section in place, with the marks it got before. */
  raise(id: number): Mesh {
    const section = this.sections[id]!
    this.raised.add(section)
    this.fixed.add(section.mesh)
    this.rebuild(section)
    this.draw(section)
    return section.mesh
  }

  /** Takes it away, until the car comes back. */
  lower(id: number): void {
    const section = this.sections[id]!
    this.raised.delete(section)
    section.mesh.removeFromParent()
    section.mesh.geometry.dispose()
    if (section.body) this.world.remove(section.body)
    section.body = null
  }

  raiseAll(): void {
    for (const { id } of this.sections) this.raise(id)
  }

  /** Whether a rail hit at this speed, in m/s, stands without a mark. */
  holds(speed: number, id: number): boolean {
    return speed < this.sections[id]!.spec.holds
  }

  /** Bends or breaks the rail. Gives how it pushes back, in N·s, or null when it does not give way. */
  hit({ id, point, normal, velocity, mass, dt }: Ram): Vector3 | null {
    const { line, spec, from, to } = this.sections[id]!
    const { force, breaks } = spec
    const at = this.nearest(line, from, to === line.offsets.length - 1 ? to : to - 1, point) // the next section starts at `to`
    const outward = this.outward(line, at)
    const facing = normal.dot(outward)
    const isEnd = !this.isJoined(line, at - 1) || !this.isJoined(line, at)
    if (isEnd && Math.abs(facing) < END_ON) {
      const speed = -velocity.dot(normal)
      const left = speed ** 2 - (2 * force * breaks) / mass
      if (left <= 0) return null
      this.break(line, at, velocity)
      return normal.clone().multiplyScalar(mass * (speed - Math.sqrt(left)))
    }
    // Always across the rail: between two sections, the engine also finds an edge that is not there.
    const way = -Math.sign(facing) || 1
    const speed = Math.max(0, way * velocity.dot(outward))
    this.push(line, at, way * speed * dt)
    if (Math.abs(line.pushed[at]!) > breaks) this.break(line, at, velocity)
    return outward.multiplyScalar(-way * Math.min(force * dt, mass * speed))
  }

  /** As good as new, everywhere. */
  repair(): void {
    this.debris.clear()
    for (const line of new Set(this.sections.map((section) => section.line))) {
      const damaged = line.sections.filter(({ from, to }) => line.pushed.subarray(from, to + 1).some(Boolean) || this.hasGap(line, from, to))
      line.pushed.fill(0)
      line.broken.clear()
      for (const section of damaged) this.rebuild(section)
    }
  }

  /** Draws what changed since the last frame. */
  update(): void {
    this.debris.update()
    for (const section of this.raised) if (section.isStale) this.draw(section)
  }

  /** Cut where the kind changes, and in pieces short enough to redraw. */
  private addLine(track: Path, side: RoadSide['side'], offsets: Line['offsets'], specs: Line['specs']): void {
    const line: Line = { specs, track, side, offsets, pushed: new Float32Array(offsets.length), broken: new Set(), sections: [] }
    let to = 0
    for (let from = 0; from < offsets.length - 1; from = to) {
      to = from + 1
      while (to < offsets.length - 1 && to % SECTION && specs[to] === specs[from]) to++
      const spec = specs[from]
      if (!spec || offsets.slice(from, to + 1).every((offset) => offset === null)) continue
      const section: Section = { line, spec, from, to, mesh: new Mesh(new BufferGeometry(), this.materials), id: this.sections.length, body: null, isStale: true }
      section.mesh.userData.reach = REACH
      line.sections.push(section)
      this.sections.push(section)
    }
  }

  /** Whether the rail goes on from a road point to the next. */
  private isJoined({ offsets, broken }: Line, i: number): boolean {
    return offsets[i] != null && offsets[i + 1] != null && !broken.has(Math.floor(i / BEAM))
  }

  private hasGap({ broken }: Line, from: number, to: number): boolean {
    return [...broken].some((beam) => beam * BEAM >= from && beam * BEAM < to)
  }

  /** A spot of the rail where it is now: metres above the road, and behind its front. */
  private spot({ track, side, offsets, pushed }: Line, i: number, height: number, out = 0): Vector3 {
    return new Vector3(...track.pointAt(i, side * (offsets[i]! + OFFSET + pushed[i]! + out), height))
  }

  /** Unit horizontal direction away from the road. */
  private outward({ track, side }: Line, i: number): Vector3 {
    const [x, z] = track.directionAt(i)
    return new Vector3(-z * side, 0, x * side)
  }

  private nearest(line: Line, from: number, to: number, point: Vector3): number {
    let [best, closest] = [from, Infinity]
    for (let i = from; i <= to; i++) {
      if (line.offsets[i] === null) continue
      const { x, z } = this.spot(line, i, 0)
      const gap = Math.hypot(x - point.x, z - point.z)
      if (gap < closest) [best, closest] = [i, gap]
    }
    return best
  }

  /** Pushes the rail around a point, less and less with the distance, up to its ends. */
  private push(line: Line, at: number, depth: number): void {
    const { pushed, specs } = line
    const reach = specs[at]!.reach / POINT_SPACING
    pushed[at]! += depth
    const ends = [at, at]
    for (const [k, way] of [-1, 1].entries()) {
      for (let i = at + way; Math.abs(i - at) < reach; i += way) {
        if (!this.isJoined(line, Math.min(i, i - way)) || specs[i]!.holds === Infinity) break
        const far = Math.max(0, Math.abs(i - at) - 1) / (reach - 1) // the closest points follow entirely
        pushed[i]! += (depth * (1 + Math.cos(Math.PI * far))) / 2
        ends[k] = i
      }
    }
    this.refresh(line, ends[0]!, ends[1]!)
  }

  /** Tears off the beam at a point, and throws it the way the car goes. */
  private break(line: Line, at: number, velocity: Vector3): void {
    const first = this.isJoined(line, at) ? at : at - 1 // the last point of a rail has no beam of its own
    if (first < 0 || !this.isJoined(line, first)) return
    const beam = Math.floor(first / BEAM)
    const inBeam = Array.from({ length: BEAM }, (_, k) => beam * BEAM + k).filter((i) => this.isJoined(line, i))
    const [from, to] = [inBeam[0]!, inBeam.at(-1)! + 1]
    const height = 0.6
    const [a, b] = [this.spot(line, from, height), this.spot(line, to, height)]
    line.broken.add(beam)

    const along = b.clone().sub(a).normalize()
    const side = along.clone().cross(new Vector3(0, 1, 0)).normalize()
    const rotation = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(along, side.clone().cross(along), side))
    const flight = velocity.clone().multiplyScalar(0.8).add(new Vector3(0, 2.5, 0))
    const away = velocity.clone().setY(0).normalize()
    const spin = along.multiplyScalar(4).add(new Vector3(0, beam % 2 ? 3 : -3, 0)) // one way or the other
    this.debris.throw(line.specs[from]!, a.add(b).multiplyScalar(0.5).addScaledVector(away, 0.5), rotation, flight, spin)
    this.refresh(line, from, to)
  }

  private refresh(line: Line, from: number, to: number): void {
    for (const section of line.sections) if (section.from <= to && section.to >= from) this.rebuild(section)
  }

  /** Gives its new shape to the physics engine. The drawing waits for the next frame. */
  private rebuild(section: Section): void {
    if (!this.raised.has(section)) return
    const { line, from, to } = section
    if (section.body) this.world.remove(section.body)
    const points: number[] = []
    const corners: number[] = []
    for (let i = from; i < to; i++) {
      if (!this.isJoined(line, i)) continue
      const a = points.length / 3
      for (const k of [i, i + 1]) for (const height of SOLID) points.push(...this.spot(line, k, height).toArray())
      corners.push(a, a + 1, a + 2, a + 2, a + 1, a + 3)
    }
    section.body = this.world.addTriangles(new Float32Array(points), corners, 'rail', section.id)
    section.isStale = true
  }

  private draw(section: Section): void {
    const { line, spec, from, to, mesh } = section
    const { track, side, offsets, pushed } = line
    const { post } = spec
    // The rail and its posts, then the reflectors.
    const layers = [0, 1].map(() => ({ positions: [] as number[], colors: [] as number[] })) as [Layer, Layer]
    const paint = new Color()
    const quad = (color: number, a: Vector3, b: Vector3, c: Vector3, d: Vector3, layer = layers[0]) => {
      paint.set(color)
      for (const corner of [a, b, c, c, b, d]) {
        layer.positions.push(corner.x, corner.y, corner.z)
        layer.colors.push(paint.r, paint.g, paint.b)
      }
    }
    const spots = (i: number) => spec.section.map((points) => points.map(([out, height]) => this.spot(line, i, height - spec.drop * Math.abs(pushed[i]!), out)))
    let here = offsets[from] == null ? null : spots(from)
    for (let i = from; i < to; i++) {
      const next = offsets[i + 1] == null ? null : spots(i + 1)
      if (here && next && this.isJoined(line, i)) {
        here.forEach((points, k) => {
          for (let n = 1; n < points.length; n++) quad(spec.color, points[n - 1]!, points[n]!, next[k]![n - 1]!, next[k]![n]!)
        })
      }
      here = next
    }

    const isLast = (i: number) => i === to && to === offsets.length - 1
    for (let i = from; i < to || isLast(i); i++) {
      if (offsets[i] == null) continue
      if (offsets[i - 1] == null) this.drawTip(section, i, -1, quad)
      if (offsets[i + 1] == null) this.drawTip(section, i, 1, quad)
      if (!post || i % (post.every / POINT_SPACING)) continue
      const isDown = [i - 1, i].every((k) => line.broken.has(Math.floor(k / BEAM)))
      const lean = Math.sign(pushed[i]!) * (isDown ? KNOCKED_DOWN : Math.min(MAX_LEAN, LEAN * Math.abs(pushed[i]!)))
      const foot = new Vector3(...track.pointAt(i, side * (offsets[i]! + OFFSET + post.out), 0))
      const out = this.outward(line, i)
      const up = new Vector3(0, Math.cos(lean), 0).addScaledVector(out, Math.sin(lean))
      const across = new Vector3(0, -Math.sin(lean), 0).addScaledVector(out, Math.cos(lean))
      const along = new Vector3(-out.z, 0, out.x)
      this.drawBox(foot, along, across, up, [post.width, post.width, post.height], (...corners) => quad(post.color, ...corners))
      if (i % (REFLECTORS / POINT_SPACING)) continue
      const { size, apart } = REFLECTOR
      const middle = foot.addScaledVector(up, post.height + size / 2)
      const [dirX, dirZ] = track.directionAt(i)
      for (const way of [-1, 1]) {
        const at = middle.clone().add(new Vector3(dirX, 0, dirZ).multiplyScalar(way * apart))
        // Turned to its driver, so that it is lit as well.
        const corner = (u: number, v: number) => at.clone().addScaledVector(across, u * side * -way * (size / 2)).addScaledVector(up, v * (size / 2))
        quad(side === way ? LEFT_REFLECTOR : RIGHT_REFLECTOR, corner(-1, -1), corner(1, -1), corner(-1, 1), corner(1, 1), layers[1])
      }
    }

    mesh.geometry.dispose()
    const [solid, shiny] = layers
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute([...solid.positions, ...shiny.positions], 3))
    geometry.setAttribute('color', new Float32BufferAttribute([...solid.colors, ...shiny.colors], 3))
    // Across each reflector, in the order of the corners of a quad.
    const across = new Uint8Array((2 * (solid.positions.length + shiny.positions.length)) / 3)
    for (let i = (2 * solid.positions.length) / 3; i < across.length; i += 12) across.set([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1], i)
    geometry.setAttribute('uv', new BufferAttribute(across, 2))
    geometry.addGroup(0, solid.positions.length / 3, 0)
    if (shiny.positions.length) geometry.addGroup(solid.positions.length / 3, shiny.positions.length / 3, 1)
    geometry.computeVertexNormals()
    mesh.geometry = geometry
    mesh.visible = solid.positions.length > 0
    section.isStale = false
  }

  /** What closes a rail at a point, on the side of the road's start (-1) or end (1). */
  private drawTip({ line, spec }: Section, i: number, way: number, quad: Quad): void {
    const { track } = line
    const out = this.outward(line, i)
    const [dirX, dirZ] = track.directionAt(i)
    const along = new Vector3(dirX * way, 0, dirZ * way)
    if (spec.tip === 'block') this.drawBox(this.spot(line, i, 0), along, out, new Vector3(0, 1, 0), BLOCK, (...corners) => quad(railSpecs.concrete.color, ...corners))
    if (spec.tip !== 'plate') return
    const steps = 3
    const at = (k: number, height: number) => {
      const turn = (k / steps) * (Math.PI / 2)
      return this.spot(line, i, height).addScaledVector(along, PLATE.length * Math.sin(turn)).addScaledVector(out, PLATE.out * (1 - Math.cos(turn)))
    }
    for (let k = 0; k < steps; k++) quad(spec.color, at(k, PLATE.from), at(k, PLATE.to), at(k + 1, PLATE.from), at(k + 1, PLATE.to))
  }

  /** Four sides and a top, standing on `foot`. */
  private drawBox(foot: Vector3, along: Vector3, across: Vector3, up: Vector3, [length, width, height]: [number, number, number], quad: (...corners: Corners) => void): void {
    const corner = (u: number, v: number) => foot.clone().addScaledVector(along, (u * length) / 2).addScaledVector(across, (v * width) / 2)
    const ring = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)]
    const top = ring.map((point) => point.clone().addScaledVector(up, height))
    ring.forEach((point, k) => quad(point, top[k]!, ring[(k + 1) % 4]!, top[(k + 1) % 4]!))
    quad(top[0]!, top[1]!, top[3]!, top[2]!)
  }
}

interface Layer {
  positions: number[]
  colors: number[]
}
type Corners = [a: Vector3, b: Vector3, c: Vector3, d: Vector3]
type Quad = (color: number, ...corners: Corners) => void

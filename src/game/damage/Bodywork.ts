import { BufferAttribute, MathUtils, Mesh, Vector3, type BufferGeometry, type Object3D } from 'three'
import { TessellateModifier } from 'three/addons/modifiers/TessellateModifier.js'
import type { Blow } from '../car'
import type { Dimensions, VehicleDamage } from '../vehicles/spec'

const FACET = 0.3 // metres: longest edge of the sheet metal, so that it can crumple
const CUTS = 12 // times an edge can be halved, enough for the longest car
const EDGE = 0.12 // share of the length, or of the height, over which a zone blends into the next
const FOLD = Math.cos(MathUtils.degToRad(32)) // a sharper angle between two panels stays an edge
const WRINKLES = 0.45 // share of the dent that goes in all directions
const { smoothstep } = MathUtils

interface Panel {
  mesh: Mesh<BufferGeometry>
  /** Corners as they left the factory, in the car. */
  rest: Float32Array
  /** Of each corner: metres per m/s lost, most metres, and which way it wrinkles. Worked out once, crashes must be quick. */
  softness: Float32Array
  limit: Float32Array
  wrinkle: Float32Array
  /** For each corner, the others at the same spot that share its shading: a soft bend, not a sharp fold. */
  soft: number[][]
  /** Metres the most crushed corner moved. */
  crush: number
  /** Dented since its shading was last worked out. */
  isStale: boolean
}

/** The sheet metal of a car: every mesh of its body gives way together, each zone in its own way. */
export class Bodywork {
  private readonly panels: Panel[] = []

  /** The meshes must have no position nor rotation of their own: their corners are in the car. */
  constructor(
    body: Object3D,
    private readonly dimensions: Dimensions,
    private readonly damage: VehicleDamage,
  ) {
    const cut = new TessellateModifier(FACET, CUTS)
    body.traverse((child) => {
      if (!(child instanceof Mesh)) return
      const whole = child.geometry as BufferGeometry
      whole.deleteAttribute('uv')
      child.geometry = cut.modify(whole)
      whole.dispose()
      const panel = this.measure(child)
      shade(panel)
      this.panels.push(panel)
    })
  }

  /** Pushes the metal in around the contact. Call `settle` after the last one. */
  dent({ box, push, speed }: Blow): void {
    const { spread } = this.damage
    const { min, max } = box
    for (const panel of this.panels) {
      const { rest, softness, limit, wrinkle } = panel
      const position = panel.mesh.geometry.getAttribute('position') as BufferAttribute
      const { array } = position
      for (let i = 0, k = 0; k < rest.length; i++, k += 3) {
        const [x, y, z] = [rest[k]!, rest[k + 1]!, rest[k + 2]!]
        // Tens of thousands of corners, in the middle of a drive: `Math.hypot` would take several times longer.
        const gx = x < min.x ? min.x - x : x > max.x ? x - max.x : 0
        const gy = y < min.y ? min.y - y : y > max.y ? y - max.y : 0
        const gz = z < min.z ? min.z - z : z > max.z ? z - max.z : 0
        const gap = Math.sqrt(gx * gx + gy * gy + gz * gz)
        if (gap >= spread) continue
        const depth = (speed * softness[i]! * (1 + Math.cos((Math.PI * gap) / spread))) / 2
        const dx = array[k]! - x + depth * (push.x + wrinkle[k]!)
        const dy = array[k + 1]! - y + depth * (push.y + wrinkle[k + 1]!)
        const dz = array[k + 2]! - z + depth * (push.z + wrinkle[k + 2]!)
        const moved = Math.sqrt(dx * dx + dy * dy + dz * dz)
        const share = Math.min(1, limit[i]! / moved)
        array[k] = x + dx * share
        array[k + 1] = y + dy * share
        array[k + 2] = z + dz * share
        panel.crush = Math.max(panel.crush, moved * share)
        panel.isStale = true
      }
    }
  }

  /** Shades the new shape. */
  settle(): void {
    for (const panel of this.panels) {
      if (!panel.isStale) continue
      const { geometry } = panel.mesh
      geometry.getAttribute('position').needsUpdate = true
      shade(panel)
      geometry.computeBoundingSphere()
      panel.isStale = false
    }
  }

  get isBent(): boolean {
    return this.panels.some(({ crush }) => crush > 0)
  }

  /** Metres the most crushed corner of these meshes moved. */
  crushOf(part: Object3D): number {
    return Math.max(0, ...this.panels.filter(({ mesh }) => isInside(mesh, part)).map(({ crush }) => crush))
  }

  repair(): void {
    for (const panel of this.panels) {
      if (!panel.crush) continue
      ;(panel.mesh.geometry.getAttribute('position') as BufferAttribute).copyArray(panel.rest)
      panel.crush = 0
      panel.isStale = true
    }
    this.settle()
  }

  private measure(mesh: Panel['mesh']): Panel {
    const rest = Float32Array.from(mesh.geometry.getAttribute('position').array)
    const count = rest.length / 3
    const [softness, limit, wrinkle] = [new Float32Array(count), new Float32Array(count), new Float32Array(rest.length)]
    const spot = new Vector3()
    for (let i = 0; i < count; i++) {
      const zone = this.give(spot.fromArray(rest, 3 * i))
      softness[i] = zone.softness
      limit[i] = zone.limit
      for (let axis = 0; axis < 3; axis++) wrinkle[3 * i + axis] = (scatter(spot, axis) - 0.5) * WRINKLES
    }
    return { mesh, rest, soft: findSoft(mesh.geometry), softness, limit, wrinkle, crush: 0, isStale: false }
  }

  /** How the metal gives way at a spot of the car: its zone, or a blend of two. */
  private give({ y, z }: Vector3): { softness: number; limit: number } {
    const { front, rear, roof, sides } = this.damage.zones
    const along = z / this.dimensions.length + 0.5
    const up = y / this.dimensions.height
    const inFront = 1 - smoothstep(along, front.until - EDGE / 2, front.until + EDGE / 2)
    const inRear = smoothstep(along, rear.from - EDGE / 2, rear.from + EDGE / 2)
    const between = 1 - inFront - inRear
    const inRoof = between * smoothstep(up, roof.from - EDGE / 2, roof.from + EDGE / 2)
    const blend = (key: 'softness' | 'limit') =>
      front[key] * inFront + rear[key] * inRear + roof[key] * inRoof + sides[key] * (between - inRoof)
    return { softness: blend('softness'), limit: blend('limit') }
  }
}

/** Of flat triangles, three corners each. */
function findSoft(geometry: BufferGeometry): number[][] {
  geometry.computeVertexNormals()
  const [position, normal] = [geometry.getAttribute('position'), geometry.getAttribute('normal')]
  const spots = new Map<string, number[]>()
  const keyOf = (i: number) => [position.getX(i), position.getY(i), position.getZ(i)].map((value) => Math.round(value * 5000)).join()
  for (let i = 0; i < position.count; i++) {
    const key = keyOf(i)
    const list = spots.get(key)
    if (list) list.push(i)
    else spots.set(key, [i])
  }
  const dot = (i: number, k: number) => normal.getX(i) * normal.getX(k) + normal.getY(i) * normal.getY(k) + normal.getZ(i) * normal.getZ(k)
  // One for each way the metal faces: however many triangles a flat panel was cut into, it weighs the same.
  return Array.from({ length: position.count }, (_, i) => {
    const kept = [i]
    for (const k of spots.get(keyOf(i))!) if (dot(i, k) > FOLD && kept.every((other) => dot(other, k) < 0.9995)) kept.push(k)
    return kept.slice(1)
  })
}

/** Rounds the shading of the soft bends, in the shape the metal has now. */
function shade({ mesh: { geometry }, soft }: Pick<Panel, 'mesh' | 'soft'>): void {
  geometry.computeVertexNormals()
  const normal = geometry.getAttribute('normal') as BufferAttribute
  const { array } = normal
  const flat = new Float32Array(array)
  for (let i = 0; i < soft.length; i++) {
    const others = soft[i]!
    if (!others.length) continue
    let [x, y, z] = [flat[3 * i]!, flat[3 * i + 1]!, flat[3 * i + 2]!]
    for (const k of others) {
      x += flat[3 * k]!
      y += flat[3 * k + 1]!
      z += flat[3 * k + 2]!
    }
    const size = Math.sqrt(x * x + y * y + z * z) || 1
    array[3 * i] = x / size
    array[3 * i + 1] = y / size
    array[3 * i + 2] = z / size
  }
  normal.needsUpdate = true
}

function isInside(object: Object3D, parent: Object3D): boolean {
  for (let at: Object3D | null = object; at; at = at.parent) if (at === parent) return true
  return false
}

/** 0 to 1, always the same for a spot: corners that touch stay together. */
function scatter({ x, y, z }: Vector3, axis: number): number {
  const mm = (value: number) => Math.round(value * 1000)
  const value = Math.sin(mm(x) * 12.9898 + mm(y) * 78.233 + mm(z) * 37.719 + axis * 53.11) * 43758.5453
  return value - Math.floor(value)
}

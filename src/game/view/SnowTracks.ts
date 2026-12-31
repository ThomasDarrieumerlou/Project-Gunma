import { BufferAttribute, BufferGeometry, DataTexture, DynamicDrawUsage, LinearFilter, Mesh, MeshLambertMaterial, SRGBColorSpace, Vector3 } from 'three'
import type { Car } from '../car'
import { WHEELS } from '../physics/chassis'
import type { Weather } from '../weather/Weather'

export const trackSettings = {
  /** Pieces kept for each wheel, the oldest go first, and metres of each: 1 km behind the car. */
  pieces: 2000,
  step: 0.5,
  /** Metres across, for each metre of tyre: snow is pushed aside. */
  spread: 1.5,
  /** Snow from which the car leaves tracks, 0 to 1. */
  from: 0.3,
  opacity: 0.85,
}

const JUMP = 4 // metres: further, the car was moved, it did not drive
const LIFT = 0.03 // metres above the road, over its paint
/** Across a track: a bright ridge on each side, then packed snow. Brightness and opacity, 0 to 255. */
const PROFILE = [[225, 0], [235, 170], [120, 235], [92, 255], [104, 255], [92, 255], [120, 235], [235, 170], [225, 0]]

/** What the wheels leave in the snow, for a while. */
export class SnowTracks {
  readonly mesh: Mesh<BufferGeometry, MeshLambertMaterial>
  private readonly positions = new BufferAttribute(new Float32Array(WHEELS.length * trackSettings.pieces * 4 * 3), 3).setUsage(DynamicDrawUsage)
  /** For each wheel: where its last piece ends, and the two corners there. */
  private readonly ends: ({ at: Vector3; left: Vector3; right: Vector3 } | null)[] = WHEELS.map(() => null)
  private next = 0

  constructor() {
    const count = this.positions.count
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', this.positions)
    geometry.setAttribute('normal', new BufferAttribute(Float32Array.from({ length: count * 3 }, (_, i) => (i % 3 === 1 ? 1 : 0)), 3))
    geometry.setAttribute('uv', new BufferAttribute(Float32Array.from({ length: count * 2 }, (_, i) => (i % 2 ? 0.5 : (i / 2) % 2)), 2))
    geometry.setIndex(Array.from({ length: count / 4 }, (_, i) => [0, 1, 2, 1, 3, 2].map((corner) => 4 * i + corner)).flat())
    const map = new DataTexture(Uint8Array.from(PROFILE.flatMap(([light, alpha]) => [light! * 0.94, light! * 0.97, light!, alpha!])), PROFILE.length, 1)
    map.colorSpace = SRGBColorSpace
    map.magFilter = map.minFilter = LinearFilter
    map.needsUpdate = true
    const material = new MeshLambertMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 })
    this.mesh = new Mesh(geometry, material)
    this.mesh.frustumCulled = false // it grows with the drive
    this.mesh.visible = false
  }

  update(car: Pick<Car, 'position' | 'rotation' | 'wheels' | 'isStanding' | 'road' | 'spec'>, { cover }: Pick<Weather, 'cover'>): void {
    const { from, opacity, step, spread, pieces } = trackSettings
    if (cover < from) {
      if (this.mesh.visible) this.clear()
      return
    }
    this.mesh.visible = true
    this.mesh.material.opacity = opacity * Math.min(1, (cover - from) / 0.3)
    const { wheelRadius, tyreWidth } = car.spec.dimensions
    const isMarking = car.isStanding && !car.road.track.isInTunnel(car.road.index)
    this.positions.clearUpdateRanges()
    WHEELS.forEach((_, wheel) => {
      const at = car.wheels[wheel]!.position.clone()
      at.y -= wheelRadius - LIFT
      at.applyQuaternion(car.rotation).add(car.position)
      const last = this.ends[wheel]
      const length = last?.at.distanceTo(at) ?? Infinity
      if (!isMarking || length > JUMP) {
        this.ends[wheel] = isMarking ? { at, left: at, right: at } : null
        return
      }
      if (length < step) return
      const half = (tyreWidth * spread) / 2
      side.set(last!.at.z - at.z, 0, at.x - last!.at.x).normalize().multiplyScalar(half) // to the right of the way it goes
      const [left, right] = [at.clone().sub(side), at.clone().add(side)]
      const isFirst = last!.left === last!.at
      const corners = [isFirst ? last!.at.clone().sub(side) : last!.left, isFirst ? last!.at.clone().add(side) : last!.right, left, right]
      const first = 4 * (this.next * WHEELS.length + wheel)
      corners.forEach(({ x, y, z }, k) => this.positions.setXYZ(first + k, x, y, z))
      this.positions.addUpdateRange(first * 3, 12)
      this.positions.needsUpdate = true
      this.ends[wheel] = { at, left, right }
      if (wheel === WHEELS.length - 1) this.next = (this.next + 1) % pieces
    })
  }

  private clear(): void {
    this.mesh.visible = false
    this.positions.array.fill(0)
    this.positions.clearUpdateRanges()
    this.positions.needsUpdate = true
    this.ends.fill(null)
    this.next = 0
  }
}

const side = new Vector3()

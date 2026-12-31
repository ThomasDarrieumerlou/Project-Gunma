import { BufferAttribute, Group, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Vector3, type BufferGeometry, type Object3D } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Blow } from '../car'
import { Wreck } from '../damage/Wreck'
import { shineAtNight } from '../lighting/Lighting'
import { WHEELS } from '../physics/chassis'
import { createRimMaterial, createWheel } from '../scenery/carBody'
import { CarModel, type Lamp } from '../scenery/carModel'
import { CarPaint } from '../scenery/carPaint'
import type { CarSetup } from '../vehicles/setup'
import type { PartName, VehicleSpec } from '../vehicles/spec'
import { BRAKE, SPEED, STEER, TURN, WHEEL, type Pose } from './pose'

const DISC = 0.6 // brake discs, as a share of the wheels
const [DISC_COLOR, TYRE_COLOR] = [0x54585e, 0x15171a]
const KNEE = 0.55
const AFTER_SKY = 2.5 // the sky only fills what nothing covers: a car one sees through comes later, and before the rain

/** The same corners, moved with their mesh, and in the colour of their material: pieces can then be one single mesh. */
function plain(geometry: BufferGeometry, material?: MeshStandardMaterial): BufferGeometry {
  const loose = geometry.index ? geometry.toNonIndexed() : geometry.clone()
  for (const name of Object.keys(loose.attributes)) if (name !== 'position' && name !== 'normal') loose.deleteAttribute(name)
  if (!material) return loose
  const { r, g, b } = material.color
  const { count } = loose.getAttribute('position')
  loose.setAttribute('color', new BufferAttribute(Float32Array.from({ length: 3 * count }, (_, i) => [r, g, b][i % 3]!), 3))
  return loose
}

/** Right in front of the headlights of the player, a car keeps its colour: past `KNEE`, its light only gets close to 1. */
function soften<Lit extends MeshStandardMaterial>(material: Lit): Lit {
  const [compile, key] = [material.onBeforeCompile, material.customProgramCacheKey()]
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer)
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `float strongest = max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b));
      if (strongest > ${KNEE}) outgoingLight *= (1.0 - (1.0 - ${KNEE}) * exp((${KNEE} - strongest) / (1.0 - ${KNEE}))) / strongest;
      #include <opaque_fragment>`,
    )
  }
  material.customProgramCacheKey = () => `${key}-soft`
  return material
}

/** A mesh of the model, among those merged in one piece. */
interface Source {
  mesh: Mesh<BufferGeometry>
  part: PartName | null
  lamp: Lamp | null
}
const spot = new Vector3()
const IN_PLACE = new Matrix4()

/** The shape of a vehicle in five pieces rather than fifty. Made once for all the cars that look like it, or for a single one that can be dented. */
export class OtherCarShape {
  readonly shell: BufferGeometry
  readonly rest: BufferGeometry
  readonly headlights: BufferGeometry
  readonly rearLights: BufferGeometry
  readonly wheel: BufferGeometry
  /** All of the body, to hide what is behind its near side. */
  readonly whole: BufferGeometry

  /** Null for a car that nothing dents. */
  private readonly wreck: Wreck | null
  /** What each of the first four pieces is made of, in the same order. */
  private readonly sources: Source[][] = [[], [], [], []]

  constructor(readonly spec: VehicleSpec, isFragile = false) {
    const model = new CarModel(spec)
    this.wreck = isFragile ? new Wreck(model, spec) : null
    const [shell, rest, front, rear]: BufferGeometry[][] = [[], [], [], []]
    const lamps = new Map(model.lamps.map(({ mesh, isFront }) => [mesh as Mesh, isFront ? front! : rear!]))
    model.body.updateMatrixWorld(true)
    model.body.traverse((object) => {
      if (!(object instanceof Mesh)) return
      const isPaint = object.material === model.paint.material
      const list = lamps.get(object) ?? (isPaint ? shell! : rest!)
      const part = [...model.parts].find(([, { group }]) => isInside(object, group))?.[0] ?? null
      this.sources[[shell!, rest!, front!, rear!].indexOf(list)]!.push({ mesh: object, part, lamp: model.lamps.find(({ mesh }) => mesh === object) ?? null })
      list.push(plain(object.geometry, list === rest ? object.material : undefined).applyMatrix4(object.matrixWorld))
    })
    const [shellPiece, restPiece, headlights, rearLights] = [shell, rest, front, rear].map((pieces) => mergeGeometries(pieces!)!) as [BufferGeometry, BufferGeometry, BufferGeometry, BufferGeometry]
    this.shell = shellPiece
    this.rest = restPiece
    this.headlights = headlights
    this.rearLights = rearLights
    this.whole = mergeGeometries([shellPiece, plain(restPiece), headlights, rearLights])!
    const { wheelRadius, tyreWidth } = spec.dimensions
    const { tyre, rim, disc } = createWheel(wheelRadius, tyreWidth, DISC)
    const dark = (color: number) => new MeshStandardMaterial({ color })
    this.wheel = mergeGeometries([plain(tyre, dark(TYRE_COLOR)), plain(rim, createRimMaterial()), plain(disc, dark(DISC_COLOR))])!
  }

  /** The same hits as on the real car, in the same order: the same dents. */
  dent(blows: readonly Blow[]): void {
    if (!this.wreck || !blows.length) return
    this.wreck.take(blows)
    this.mould()
  }

  repair(): void {
    if (!this.wreck?.isDamaged) return
    this.wreck.repair()
    this.mould()
  }

  /** Copies the metal of the model in the pieces. What fell off, or went out, shrinks to nothing. */
  private mould(): void {
    const { wreck } = this
    if (!wreck) return
    wreck.model.body.updateMatrixWorld(true)
    const mask = this.whole.getAttribute('position')
    let masked = 0
    for (const [i, piece] of [this.shell, this.rest, this.headlights, this.rearLights].entries()) {
      const [position, normal] = [piece.getAttribute('position'), piece.getAttribute('normal')]
      let at = 0
      for (const { mesh, part, lamp } of this.sources[i]!) {
        const [from, facing] = [mesh.geometry.getAttribute('position'), mesh.geometry.getAttribute('normal')]
        const isGone = (part && wreck.stateOf(part) === 'lost') || lamp?.isBroken
        const isInPlace = !isGone && mesh.matrixWorld.equals(IN_PLACE)
        if (isInPlace) {
          // Nearly all of them: a crash must not cost a picture.
          position.array.set(from.array, 3 * at)
          normal.array.set(facing.array, 3 * at)
          mask.array.set(from.array, 3 * masked)
        }
        for (let k = 0; k < from.count && !isInPlace; k++) {
          if (isGone) spot.set(0, 0, 0)
          else spot.fromBufferAttribute(from, k).applyMatrix4(mesh.matrixWorld)
          position.setXYZ(at + k, spot.x, spot.y, spot.z)
          mask.setXYZ(masked + k, spot.x, spot.y, spot.z)
          spot.fromBufferAttribute(facing, k).transformDirection(mesh.matrixWorld)
          normal.setXYZ(at + k, spot.x, spot.y, spot.z)
        }
        at += from.count
        masked += from.count
      }
      position.needsUpdate = normal.needsUpdate = true
      piece.computeBoundingSphere()
    }
    mask.needsUpdate = true
    this.whole.computeBoundingSphere()
  }
}

function isInside(object: Object3D, parent: Object3D): boolean {
  for (let at: Object3D | null = object; at; at = at.parent) if (at === parent) return true
  return false
}

/** A car driven somewhere else: no physics, no beams. It only goes where it is told. */
export class OtherCar {
  readonly root = new Group()
  private readonly wheels: Mesh[]
  private readonly paint: CarPaint
  private readonly rest = soften(new MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.3, transparent: true }))
  private readonly headlights = shineAtNight(new MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff0cf, emissiveIntensity: 3, transparent: true }))
  private readonly rearLights = new MeshStandardMaterial({ color: 0x400000, emissive: 0xff1808, transparent: true })
  /** Radians the wheels have rolled. */
  private roll = 0

  constructor(readonly shape: OtherCarShape) {
    const { trackWidth, wheelbase } = shape.spec.dimensions
    this.paint = new CarPaint(shape.spec)
    soften(this.paint.material).transparent = true
    const mask = new Mesh(shape.whole, new MeshBasicMaterial({ colorWrite: false, transparent: true }))
    mask.renderOrder = AFTER_SKY
    const add = (geometry: BufferGeometry, material: MeshStandardMaterial) => {
      const mesh = new Mesh(geometry, material)
      mesh.renderOrder = AFTER_SKY + 0.1
      this.root.add(mesh)
      return mesh
    }
    this.root.add(mask)
    add(shape.shell, this.paint.material)
    add(shape.headlights, this.headlights)
    add(shape.rearLights, this.rearLights)
    add(shape.rest, this.rest)
    this.wheels = WHEELS.map(({ end, side }) => {
      const wheel = add(shape.wheel, this.rest)
      wheel.position.set((side * trackWidth) / 2, shape.spec.dimensions.wheelRadius, (end * wheelbase) / 2)
      wheel.rotation.order = 'YXZ' // it turns, then rolls
      return wheel
    })
  }

  dress(setup: CarSetup): void {
    this.paint.dress(setup)
  }

  /** 0 is invisible, and costs nothing. */
  setOpacity(opacity: number): void {
    this.root.visible = opacity > 0
    for (const material of [this.paint.material, this.rest, this.headlights, this.rearLights]) material.opacity = opacity
  }

  /** Puts it where a pose says. `delta`: seconds since the last one, for the wheels. */
  show(pose: Pose, delta: number): void {
    this.root.position.fromArray(pose)
    this.root.quaternion.fromArray(pose, TURN)
    this.roll = (this.roll + (pose[SPEED]! * delta) / this.shape.spec.dimensions.wheelRadius) % (2 * Math.PI)
    this.wheels.forEach((wheel, i) => {
      wheel.position.y = pose[WHEEL + i]!
      wheel.rotation.x = -this.roll
      wheel.rotation.y = WHEELS[i]!.end < 0 ? pose[STEER]! : 0
    })
    this.rearLights.emissiveIntensity = pose[BRAKE]! > 0 ? 4 : 0.6
  }
}

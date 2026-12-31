import {
  AdditiveBlending,
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SpotLight,
  Vector3,
  type Object3D,
} from 'three'
import { shineAtNight, type NightLight } from '../lighting/Lighting'
import type { Car, Controls } from '../car'
import { WHEELS } from '../physics/chassis'
import { finishes, stockSetup, type CarSetup } from '../vehicles/setup'
import type { PartName, VehicleSpec } from '../vehicles/spec'
import { CarBody, createRimMaterial, createWheel } from './carBody'

const HEADLIGHT = 520 // of each side
const SPLAY = 0.22 // each beam leans to its own side, by this share of the angle they light together
const AIM = { ahead: 20, down: 0.95 } // metres
const BROKEN = 0x1c1e22 // colour of a lamp that is out for good
const LAMP = 0.06 // depth of the lamps
const CELLS = 3 // of a rear light
const LOWER = 0.36 // height of the other colour of the doors, as a share of the car
const DIRT = 0x4a3c2a
const BACKWARDS = new Vector3(0, 0, 1)

const DISC = 0.6 // brake discs, as a share of the wheels
const GLOW = 1.1 // light of a disc at its hottest
const FLAME = { length: 0.55, lasts: 0.07 } // metres and seconds, for the loudest bang

type Size = [x: number, y: number, z: number]

/** A headlight or a rear light. */
export interface Lamp {
  mesh: Mesh<BoxGeometry, MeshStandardMaterial>
  isFront: boolean
  /** -1 on the left, 1 on the right. */
  side: number
  /** While it works. */
  color: number
  glow: number
  isBroken: boolean
}

/** Something that can come off. */
export interface Part {
  group: Group
  /** Once loose, it turns by `angle` around `axis` at `hinge`, all in the car. */
  hinge: Vector3
  axis: Vector3
  angle: number
  /** Where it flies, m/s in the car. */
  away: Vector3
}

/** Two colours, one above the other, that another hue can cover at an angle, then the dirt, thicker at the bottom. */
function createPaint() {
  const material = new MeshStandardMaterial()
  const look = { lower: { value: new Color() }, split: { value: 0 }, pearl: { value: 0 }, grime: { value: 0 }, dirt: { value: new Color(DIRT) } }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, look)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 onCar;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nonCar = position;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 onCar;\nuniform vec3 lower, dirt;\nuniform float split, pearl, grime;')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        diffuseColor.rgb = mix(lower, diffuseColor.rgb, step(split, onCar.y));
        float aslant = 1.0 - abs(dot(normal, normalize(vViewPosition)));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.gbr * 0.8 + 0.12, pearl * smoothstep(0.15, 0.9, aslant));
        float patches = 0.5 + 0.25 * sin(onCar.x * 7.0 + 3.0 * sin(onCar.z * 3.1)) + 0.25 * sin(onCar.z * 9.0 + 2.0 * sin(onCar.y * 11.0));
        float dust = clamp(grime * mix(1.25, 0.35, smoothstep(0.2, 1.1, onCar.y)) * (0.65 + 0.7 * patches), 0.0, 0.9);
        diffuseColor.rgb = mix(diffuseColor.rgb, dirt, dust);
        roughnessFactor = mix(roughnessFactor, 1.0, dust);
        metalnessFactor *= 1.0 - dust;`,
      )
  }
  material.customProgramCacheKey = () => 'car-paint'
  return { material, look }
}

/** The 3D model of any vehicle, built from its specification. Faces -z. */
export class CarModel implements NightLight {
  readonly root = new Group()
  /** Everything a crash can bend. Its meshes have their corners in the car, without a position of their own. */
  readonly body = new Group()
  readonly parts = new Map<PartName, Part>()
  readonly lamps: Lamp[] = []
  /** In the order of WHEELS. */
  private readonly wheels: Mesh[] = []
  /** Front, then rear. */
  private readonly discs = [0, 1].map(() => new MeshStandardMaterial({ color: 0x54585e, roughness: 0.45, metalness: 0.6 }))
  /** Out of both tailpipes. */
  private readonly flames = new Group()
  private flame = 0
  private readonly trim = new MeshStandardMaterial({ color: 0x15171a, roughness: 0.8 })

  readonly glass = new MeshStandardMaterial({ color: 0x0a1016, roughness: 0.1, metalness: 0.5 })
  private readonly paint = createPaint()

  private readonly headlights: { lamp: Lamp; light: SpotLight }[] = []

  constructor(private readonly spec: VehicleSpec) {
    this.root.add(this.body)
    this.addBody()
    this.addWheels()
    this.addExhaust()
    this.addHeadlights()
  }

  /** Puts the body and the wheels where the physics engine moved them. `bang`: loudness of the exhaust, 0 most of the time. */
  update(car: Pick<Car, 'position' | 'rotation' | 'wheels' | 'strain' | 'spec'>, controls: Controls, bang = 0, delta = 0): void {
    this.root.position.copy(car.position)
    this.root.quaternion.copy(car.rotation)
    const camber = MathUtils.degToRad(car.spec.physics.suspension.camber)
    car.wheels.forEach(({ position, rotation }, i) => {
      this.wheels[i]!.position.copy(position)
      this.wheels[i]!.quaternion.setFromAxisAngle(BACKWARDS, camber * WHEELS[i]!.side).multiply(rotation)
    })
    for (const { mesh, isFront } of this.lamps) if (!isFront) mesh.material.emissiveIntensity = controls.brake > 0 ? 4 : 0.6
    const { front, rear } = car.strain.brakeHeat
    for (const [i, heat] of [front, rear].entries()) {
      const disc = this.discs[i]!
      disc.emissive.setRGB(1, 0.03 + 0.17 * heat ** 2, 0.005) // dark red, then orange
      disc.emissiveIntensity = GLOW * MathUtils.smoothstep(heat, 0.2, 1)
    }
    this.flame = Math.max(bang, this.flame - delta / FLAME.lasts)
    this.flames.visible = this.flame > 0
    if (!this.flames.visible) return
    for (const flame of this.flames.children) flame.scale.set(0.6 + 0.6 * Math.random(), 0.6 + 0.6 * Math.random(), this.flame * (0.6 + 0.5 * Math.random()))
  }

  /** Colours of the garage. */
  dress({ paint, finish, lower }: CarSetup): void {
    const { material, look } = this.paint
    const { roughness, metalness, pearl } = finishes[finish]
    material.color.set(paint)
    Object.assign(material, { roughness, metalness })
    look.lower.value.set(lower ?? paint)
    look.pearl.value = pearl
  }

  /** Dirt on the paint: 0 is clean, 1 is as dirty as it gets. */
  setGrime(grime: number): void {
    this.paint.look.grime.value = grime
  }

  /** Half width of what both headlights light together, in radians. */
  setBeam(angle: number): void {
    const { length } = this.spec.dimensions
    for (const { lamp, light } of this.headlights) {
      light.angle = angle * (1 - SPLAY)
      light.target.position.set(light.position.x + lamp.side * AIM.ahead * Math.tan(angle * SPLAY), light.position.y - AIM.down, -AIM.ahead - length / 2)
    }
  }

  /** Headlights: 0 is off, 1 is full. */
  setNight(level: number): void {
    for (const { lamp, light } of this.headlights) {
      // Even dark, a light costs on every pixel. But a broken one stays: with one light less, every shader would be built again.
      light.visible = level > 0
      light.intensity = lamp.isBroken ? 0 : HEADLIGHT * level
    }
  }

  get brightness(): number {
    return this.headlights.reduce((sum, { light }) => sum + light.intensity, 0)
  }

  /** From the next `setNight`, it gives no light. */
  breakLamp(lamp: Lamp): void {
    lamp.isBroken = true
    lamp.mesh.material.color.set(BROKEN)
    lamp.mesh.material.emissive.set(0)
  }

  /** Leaves a part hanging by one side. */
  hang(name: PartName): void {
    const { group, hinge, axis, angle } = this.parts.get(name)!
    group.quaternion.setFromAxisAngle(axis, angle)
    group.position.copy(hinge).sub(hinge.clone().applyQuaternion(group.quaternion))
  }

  /** Every part back in its place, every lamp working. */
  reassemble(): void {
    for (const { group } of this.parts.values()) {
      group.position.set(0, 0, 0)
      group.quaternion.identity()
      this.body.add(group)
    }
    for (const lamp of this.lamps) {
      lamp.isBroken = false
      lamp.mesh.material.color.set(lamp.color)
      lamp.mesh.material.emissive.set(lamp.glow)
    }
  }

  private addBody(): void {
    const { length, width, height, groundClearance } = this.spec.dimensions
    const { body, cabin, rearWing } = this.spec.look
    const { material: paint, look } = this.paint
    look.split.value = LOWER * height
    this.dress({ ...stockSetup, paint: this.spec.look.paint })
    const chrome = new MeshStandardMaterial({ color: 0xb9bdc2, roughness: 0.35, metalness: 0.4 })

    const [front, rear] = [body[0]!, body.at(-1)!].map(([, up]) => up * height)
    const lampZ = length / 2 - LAMP / 2
    const amber = new MeshStandardMaterial({ color: 0xd9720f, roughness: 0.5 })
    for (const side of [-1, 1]) {
      const white = { color: 0xffffff, emissive: 0xfff0cf, emissiveIntensity: 3 }
      const headlight = this.addBox([width * 0.19, 0.1, LAMP], [side * width * 0.31, front! - 0.105, -lampZ], shineAtNight(new MeshStandardMaterial(white)))
      this.addBox([width * 0.035, 0.1, LAMP], [side * width * 0.425, front! - 0.105, 0.012 - lampZ], amber)
      const red = { color: 0x400000, emissive: 0xff1808, emissiveIntensity: 0.6 }
      const rearLight = this.addBox([width * 0.25, 0.12, LAMP], [side * width * 0.285, rear! - 0.13, lampZ], new MeshStandardMaterial(red))
      for (let i = 1; i < CELLS; i++) this.addBox([0.014, 0.121, LAMP], [side * width * (0.16 + (0.25 * i) / CELLS), rear! - 0.13, lampZ + 0.0008], this.trim)
      this.lamps.push({ mesh: headlight, isFront: true, side, color: white.color, glow: white.emissive, isBroken: false })
      this.lamps.push({ mesh: rearLight, isFront: false, side, color: red.color, glow: red.emissive, isBroken: false })
    }
    const [frontBumper, rearBumper] = [-1, 1].map((end) => this.addPart(end < 0 ? 'frontBumper' : 'rearBumper', {
      hinge: new Vector3((end * width) / 2, groundClearance + 0.1, end * lampZ),
      axis: new Vector3(0, 0, 1),
      angle: end * -0.14,
      away: new Vector3(0, 0, end * 2),
    })) as [Group, Group]
    const [along, up] = cabin[0]!
    const hood = this.addPart('hood', { hinge: new Vector3(0, up * height, (along - 0.5) * length), axis: new Vector3(1, 0, 0), angle: 0.3, away: new Vector3(0, 3, -1) })
    const deck = Math.max(...body.map(([, high]) => high)) * height
    const wing = rearWing ? this.addPart('wing', { hinge: new Vector3(width * 0.35, deck, length / 2 - 0.15), axis: new Vector3(0, 0, 1), angle: 0.12, away: new Vector3(0, 1, 2) }) : null
    new CarBody(this.spec, { paint, trim: this.trim, glass: this.glass, chrome }, this.body).build({ hood, frontBumper, rearBumper, wing })
  }

  private addPart(name: PartName, how: Omit<Part, 'group'>): Group {
    const group = new Group()
    this.parts.set(name, { group, ...how })
    this.body.add(group)
    return group
  }

  private addWheels(): void {
    const { wheelbase, trackWidth, wheelRadius, tyreWidth } = this.spec.dimensions
    const { tyre, rim, disc } = createWheel(wheelRadius, tyreWidth, DISC)
    const metal = createRimMaterial()
    for (const { end, side } of WHEELS) {
      const wheel = new Mesh(tyre, this.trim)
      wheel.position.set((side * trackWidth) / 2, wheelRadius, (end * wheelbase) / 2)
      wheel.add(new Mesh(rim, metal), new Mesh(disc, this.discs[end < 0 ? 0 : 1]))
      this.root.add(wheel)
      this.wheels.push(wheel)
    }
  }

  private addExhaust(): void {
    const { across, up, radius } = this.spec.exhaust
    const end = this.spec.dimensions.length / 2
    const steel = new MeshStandardMaterial({ color: 0x9a9ea3, roughness: 0.35, metalness: 0.7 })
    const [hot, core] = [0xff5a14, 0xffe2a8].map((color) => new MeshBasicMaterial({ color, transparent: true, opacity: 0.85, blending: AdditiveBlending, depthWrite: false }))
    const cone = (wide: number, long: number) => new ConeGeometry(wide, long, 8, 1, true).rotateX(Math.PI / 2).translate(0, 0, long / 2)
    const [outer, inner] = [cone(radius * 2, FLAME.length), cone(radius * 1.1, FLAME.length * 0.6)]
    for (const side of [-1, 1]) {
      const at = [side * across, up, end] as const
      this.body.add(new Mesh(new CylinderGeometry(radius, radius, 0.16, 12).rotateX(Math.PI / 2).translate(at[0], at[1], end - 0.076), steel))
      this.body.add(new Mesh(new CylinderGeometry(radius * 0.75, radius * 0.75, 0.16, 12).rotateX(Math.PI / 2).translate(at[0], at[1], end - 0.073), this.trim))
      const flame = new Group()
      flame.position.set(...at)
      flame.scale.z = 0.001 // out: it is not part of the size of the car
      flame.add(new Mesh(outer, hot), new Mesh(inner, core))
      this.flames.add(flame)
    }
    this.flames.visible = false
    this.root.add(this.flames)
  }

  /** A beam from each headlight. */
  private addHeadlights(): void {
    const { length } = this.spec.dimensions
    for (const lamp of this.lamps.filter(({ isFront }) => isFront)) {
      const light = new SpotLight(0xffefd0, HEADLIGHT, 130, 0, 0.65, 1.6)
      lamp.mesh.geometry.computeBoundingBox()
      lamp.mesh.geometry.boundingBox!.getCenter(light.position).setZ(-length / 2) // at the very front, or it would light the hood
      this.headlights.push({ lamp, light })
      this.root.add(light, light.target)
    }
    this.setBeam(0.62)
  }

  private addBox(size: Size, at: Size, material: MeshStandardMaterial, parent: Object3D = this.body): Mesh<BoxGeometry, MeshStandardMaterial> {
    const mesh = new Mesh(new BoxGeometry(...size).translate(...at), material)
    parent.add(mesh)
    return mesh
  }
}

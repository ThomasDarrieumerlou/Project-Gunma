import { Box3, MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import type { RoadNetwork } from './network'
import { createChassis, MAX_STEER, WHEELS, type Chassis } from './physics/chassis'
import { toneAt } from './melody'
import type { Surface, Touch, World } from './physics/World'
import { SOILS } from './roadsides'
import { roadDetails } from './roadDetails'
import { reliefAt, roadStateAt } from './roadStates'
import { Strain } from './strain'
import { crossedAt, isCoated } from './strips'
import { POINT_SPACING, type RoadPosition, type Track } from './track'
import { tyreGrip, tyreKinds, type TyreSpec } from './vehicles/setup'
import type { VehicleSpec } from './vehicles'
import { frostAt, iceAt } from './weather/ice'
import { litterAt } from './weather/litter'
import { puddleAt } from './weather/puddles'
import type { Weather } from './weather/Weather'

export interface Controls {
  /** 0 to 1. */
  throttle: number
  /** 0 to 1. Reverses once stopped. */
  brake: number
  /** -1 (right) to 1 (left). */
  steer: number
  handbrake: boolean
}

/** What the bodywork touched. m/s. */
export interface Contact {
  /** Hardest hit against a rail, a wall or a tree. */
  impact: number
  /** Speed along it while touching. */
  scrape: number
  /** Speed of the floor of the car rubbing on the ground. */
  floor: number
  /** How fast a pothole or a bump moves a wheel, up or down. */
  jolt: number
  /** How hard an axle rolled over something across the lane, 0 to 1: a bar, a joint, a lid or the edge of a repair. */
  strip: number
  /** The same, when it is made of steel. */
  clank: number
  /** How hard it ran into something light, 0 to 1: wood or stone, and hollow plastic. */
  crack: number
  plastic: number
  /** Where steel rubs on a rail or a wall, in the world. */
  at: Vector3 | null
}

/** One hit hard enough to leave a mark, in the car: x to its right, y up, z to its rear. */
export interface Blow {
  /** Around the contact. */
  box: Box3
  /** Unit vector: where the metal goes. */
  push: Vector3
  /** m/s lost, beyond what the bodywork withstands. */
  speed: number
}

/** A contact, kept until the end of the step. */
type Hit = Pick<Touch, 'surface' | 'id' | 'normal' | 'point' | 'points'>

const GRAVITY = 9.81
const STOPPED = 0.5 // m/s: slower, the car can change direction
const ROLLING = 2 // m/s: slower, the tyres alone turn and hold the car
const DRIFT_MIN_SPEED = 9
const DRIFT_END_ANGLE = 0.1
const RAIL_DRAG = 1.5 // share of the speed lost per second along a rail
const RUBBING = 0.1 // seconds: along a rail, the contact comes and goes
const SPLASH = 12 // per second: a puddle or a patch of ice takes the car in and lets it go without a jerk
const RAIL_TURN = 4 // per second: a rail turns the nose along it
/** Steered away from a wall, the car comes off it: m/s it reaches, how fast per second, and the speed it turns as if it had, even stopped. */
const LEAVING = { speed: 1.6, rate: 10, turnsAs: 5 }
const NOSE_IN = 0.7 // cosine: from there, the car faces the wall, and both ways lead out
/** Seconds after a rail or a pole gave way: more of it is the same hit, and `Handling` waits, or it would tip the car over. */
const STUNNED = 0.3
const SQUARE = 0.97 // cosine: from there, a whole side of the car hits a wall at once
const FLAT = 0.6 // from this much upwards, what is touched is the ground
const FLAT_ROAD = 0.95 // no road is so steep that its normal points less upwards
const SNAG = 0.05 // cosine: from there, a contact is against the way the car goes
const HARDEST = 1.2 // m/s: a pothole moves a wheel no faster, whatever the speed
const STANDING = 0.5 // share of the wheels on the ground
const NO_CONTACT: Contact = { impact: 0, scrape: 0, floor: 0, jolt: 0, strip: 0, clank: 0, crack: 0, plastic: 0, at: null }
const RATTLE = 9 // per second: how fast the car forgets a bar
const GRIP_LIMIT = 3 // m/s of rubbing: a normal bend and a normal start neither cry nor smoke
const FULL_SLIDE = 9
const TURNING = 0.5 // share of the grip that a bend at the limit takes from the brakes
/** Radians the nose points into a gutter that holds the car, how fast it goes back there, and how fast the wheels stop going further, per second. */
const [NOSE_IN_GUTTER, GUTTER_TURN, GUTTER_STOP] = [0.01, 6, 25]
const RUBBER = { from: 1.5, full: 8 } // m/s across the car: what a slide takes from the tyres
const [RIGHT, UP, FORWARD] = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, -1)]

const rearShareOf = ({ physics: { brakes } }: VehicleSpec) => brakes.rear / brakes.front

/** A car on its four wheels, moved by the physics engine. How it drives is all in the vehicle file. */
export class Car {
  readonly position = new Vector3()
  /** Of the body. At rest it faces -z, as in Three.js. */
  readonly rotation = new Quaternion()
  readonly velocity = new Vector3()
  /** Of each wheel in the car, in the order of WHEELS. */
  readonly wheels = WHEELS.map(() => ({ position: new Vector3(), rotation: new Quaternion() }))
  /** Rotation around y. 0 faces -z, positive turns left. */
  heading = 0
  /** Where it is on the roads. */
  road!: RoadPosition
  /** Sliding on purpose: after the handbrake, or braking into a bend. */
  drifting = false
  /** What the weather does to it. Followed at each step. */
  weather: Pick<Weather, 'grip' | 'puddles' | 'ice' | 'gust'> & Partial<Pick<Weather, 'fallen' | 'wet' | 'cover'>> = { grip: 1, puddles: 0, ice: 0, gust: new Vector3() }
  /** Water under the wheels, 0 to 1: how much of the car is in a puddle. */
  puddle = 0
  /** The same for black ice. */
  ice = 0
  /** And for dead leaves: how thick they lie. */
  leaves = 0
  /** Rough red asphalt under it, 0 to 1. */
  coating = 0
  /** How deep the wheels of one side are in a gutter, 0 to 1, and which side of the road it is on. */
  gutter = 0
  private gutterSide: -1 | 1 = 1
  /** Hz of the grooves it rolls over, 0 on a plain road. */
  tone = 0
  /** What is left of the last bar it rolled over, 0 to 1. */
  rattle = 0
  /** Heat and wear of the tyres and the brakes. */
  readonly strain: Strain
  /** On the wheels. */
  tyres: TyreSpec = tyreKinds.road
  private pedal = 0
  private isLocked = false
  /** Share of what the tyres can hold in a bend. */
  private cornering = 0
  /** Side of the car a wall is on, while it touches: its normal. */
  private readonly wall = new Vector3()
  /** The last one it touched. */
  private readonly lastWall = new Vector3()
  /** What it bends or breaks during this step, one of each kind. */
  private readonly rammed = new Map<Surface, Hit>()
  private blow: Blow | null = null
  private blows: Blow[] = []
  private sinceRam = Infinity
  private sinceWall = Infinity
  private contact: Contact = { ...NO_CONTACT }
  private chassis: Chassis
  private readonly forward = new Vector3()
  private readonly right = new Vector3()
  private readonly up = new Vector3()
  private readonly scratch = new Vector3()
  private yawRate = 0
  /** Metres of the bumps of the road under each wheel. */
  private readonly relief = WHEELS.map(() => 0)
  /** Share of the wheels on the ground. */
  private held = 0

  constructor(
    private readonly world: World,
    private readonly network: RoadNetwork,
    private file: VehicleSpec,
  ) {
    const { spec } = this
    this.strain = new Strain(spec.strain, rearShareOf(spec))
    this.chassis = createChassis(world, spec, this.position)
    world.onContact = (touch) => {
      // The floor of the car catches the joints of a kerb as if they were walls, and the car tips over.
      // On its wheels, only what it slides along can be true.
      const isSolid = touch.surface !== 'road' || (this.isStanding ? Math.abs(touch.normal.dot(this.velocity)) < SNAG * this.speed : touch.normal.y > FLAT_ROAD)
      if (isSolid) this.touch(touch)
      else this.contact.floor = Math.max(this.contact.floor, this.speed)
      return isSolid
    }
    this.placeAt(network.main, 0)
  }

  get spec(): VehicleSpec {
    return this.file
  }

  /** The same car with other settings, stopped where it is. */
  adjust(spec: VehicleSpec): void {
    const { x, y, z } = this.position
    const ground = y - this.spec.physics.suspension.lift
    this.file = spec
    this.strain.adjust(spec.strain, rearShareOf(spec))
    this.chassis.dispose()
    this.chassis = createChassis(this.world, spec, this.position)
    this.put(x, ground, z, new Matrix4().makeRotationFromQuaternion(this.rotation))
  }

  get x(): number {
    return this.position.x
  }

  get z(): number {
    return this.position.z
  }

  get speed(): number {
    return this.velocity.length()
  }

  /** Along the nose of the car, negative in reverse. */
  get forwardSpeed(): number {
    return this.velocity.dot(this.forward)
  }

  /** Across the car, positive to its right. */
  private get slideSpeed(): number {
    return this.velocity.dot(this.right)
  }

  get rpm(): number {
    return this.chassis.controller.GetEngine().GetCurrentRPM()
  }

  /** 1 and up, 0 in neutral, -1 in reverse. */
  get gear(): number {
    return this.chassis.controller.GetTransmission().GetCurrentGear()
  }

  /** On its wheels rather than in the air, on its side or on its roof. */
  get isStanding(): boolean {
    return this.held >= STANDING
  }

  /** Left by the weather and the state of the road: 1 is dry and paved. It never rains in a tunnel. */
  private get roadGrip(): number {
    const state = this.onRoad ? roadStateAt(this.road.track, this.road.index, 'grip') : 1
    const { tyres, weather, spec: { handling } } = this
    if (this.road.track.isInTunnel(this.road.index)) return tyres.dry
    const lost = (1 - handling.aquaplaning.loss * tyres.puddles * this.floating) * (1 - Math.min(1, handling.blackIce * tyres.ice) * this.ice)
    return state * this.coatingGrip * weather.grip * tyreGrip(tyres, weather.wet ?? 0, weather.cover ?? 0) * lost
  }

  /** Given by the rough red asphalt: 1 without any. It holds best where a plain road is wet. */
  private get coatingGrip(): number {
    const { dry, wet } = roadDetails.coating
    return 1 + MathUtils.lerp(dry, wet, this.weather.wet ?? 0) * this.coating
  }

  get isShifting(): boolean {
    return this.chassis.controller.GetTransmission().IsSwitchingGear()
  }

  /** Stops the car on the centre line of a road, facing its end or its start. */
  placeAt(track: Track, distance: number, isReversed = false): void {
    const index = track.indexAt(distance)
    const [x, , z] = track.points[index]!
    this.road = track.locate(x, z, index)
    const { dirX, dirZ, slope, bank, height } = this.road
    const way = isReversed ? -1 : 1
    const right = new Vector3(-dirZ, bank, dirX).multiplyScalar(way).normalize()
    const back = new Vector3(-dirX, -slope, -dirZ).multiplyScalar(way).normalize()
    const up = back.clone().cross(right).normalize()
    this.put(x, height, z, new Matrix4().makeBasis(right, up, back))
  }

  /** Stops the car on a flat spot beside a road. */
  parkAt({ x, y, z }: Vector3, heading: number): void {
    this.road = this.network.nearest(x, z)
    this.put(x, y, z, new Matrix4().makeRotationY(heading))
  }

  private put(x: number, height: number, z: number, turned: Matrix4): void {
    this.rotation.setFromRotationMatrix(turned)
    const y = height + this.spec.physics.suspension.lift + 0.02
    this.position.set(x, y, z)

    const { jolt, bodies } = this.world
    const { body, constraint, controller } = this.chassis
    const [px, r, zero] = [new jolt.RVec3(x, y, z), new jolt.Quat(...(this.rotation.toArray() as Quat)), new jolt.Vec3(0, 0, 0)]
    bodies.SetPositionRotationAndVelocity(body.GetID(), px, r, zero, zero)
    for (const object of [px, r, zero]) jolt.destroy(object)
    WHEELS.forEach((_, i) => constraint.GetWheel(i).SetAngularVelocity(0))
    controller.GetEngine().SetCurrentRPM(this.spec.physics.engine.minRpm)
    controller.GetTransmission().Set(0, 0)
    this.drifting = false
    this.puddle = this.ice = this.leaves = this.rattle = this.coating = this.gutter = this.tone = 0
    this.sinceRam = Infinity
    this.sinceWall = Infinity
    this.contact = { ...NO_CONTACT }
    this.blows = []
    this.read()
  }

  step(dt: number, controls: Controls): void {
    this.wall.set(0, 0, 0)
    this.rammed.clear()
    this.blow = null
    this.sinceRam += dt
    this.drive(controls)
    const spin = xyz(this.chassis.body.GetAngularVelocity())
    this.world.follow(this.x, this.z)
    this.world.step(dt)
    if (this.rammed.size) this.ram(spin, dt)
    if (this.blow) this.blows.push(this.blow)
    this.sinceWall = this.wall.lengthSq() ? 0 : this.sinceWall + dt
    if (!this.sinceWall) this.lastWall.copy(this.wall)
    this.read()
    this.feelRoad(dt)
    this.handle(dt, controls)
    const last = this.road
    this.road = this.network.locate(this.x, this.z, this.road, this.spec.dimensions.width / 2)
    this.feelStrips(last, dt)
    this.wearOut(dt)
    const [puddle, ice] = this.findPatches()
    const share = 1 - Math.exp(-SPLASH * dt)
    this.puddle += (puddle - this.puddle) * share
    this.ice += (ice - this.ice) * share
    this.leaves += (this.findLeaves() - this.leaves) * share
    this.coating += (this.findCoating() - this.coating) * share
    this.gutter += (this.findGutter() - this.gutter) * share
    this.tone = this.onRoad && this.isStanding ? toneAt(this.road.track, this.along(this.road), this.road.lateral, this.speed) : 0
  }

  /** Earth on the road under the car, 0 to 1. */
  get dirt(): number {
    return this.onRoad ? roadStateAt(this.road.track, this.road.index, 'dirt') : 0
  }

  /** How rough the road is under it, 0 to 1. */
  get roughness(): number {
    return this.onRoad ? Math.min(1, 0.7 * roadStateAt(this.road.track, this.road.index, 'bumps') + 0.4 * this.dirt) : 0
  }

  /** On a road rather than beside it. */
  private get onRoad(): boolean {
    return !this.road.isBeside && this.road.past === 0
  }

  /** The bumps and potholes, too small to be in the shape of the road: they move the springs as much as if they were. */
  private feelRoad(dt: number): void {
    const { jolt, bodies } = this.world
    const { constraint, body } = this.chassis
    const { mass, suspension } = this.spec.physics
    const pace = 2 * Math.PI * suspension.frequency
    WHEELS.forEach((_, i) => {
      const last = this.relief[i]!
      if (!this.onRoad || !constraint.GetWheel(i).HasContact()) {
        this.relief[i] = 0
        return
      }
      const spot = this.scratch.copy(this.wheels[i]!.position).applyQuaternion(this.rotation).add(this.position)
      const height = reliefAt(this.road.track, this.road.index, spot.x, spot.z) - this.gutterDepthAt(spot)
      this.relief[i] = height
      if (!height && !last) return
      const rate = Math.min(HARDEST, Math.max(-HARDEST, (height - last) / dt))
      this.contact.jolt = Math.max(this.contact.jolt, Math.abs(rate))
      const push = new jolt.Vec3(0, (mass / WHEELS.length) * (pace ** 2 * height + 2 * suspension.damping * pace * rate) * dt, 0)
      const at = new jolt.RVec3(spot.x, spot.y, spot.z)
      bodies.AddImpulse(body.GetID(), push, at)
      jolt.destroy(push)
      jolt.destroy(at)
    })
  }

  /** The front axle, then the rear one. */
  private feelStrips(last: RoadPosition, dt: number): void {
    const { track, lateral, dirX, dirZ } = this.road
    this.rattle *= Math.exp(-RATTLE * dt)
    if (track !== last.track || !this.onRoad || !this.isStanding) return
    const { wheelbase, trackWidth } = this.spec.dimensions
    const reach = (wheelbase / 2) * (this.forward.x * dirX + this.forward.z * dirZ)
    for (const axle of [reach, -reach]) {
      const kind = crossedAt(track, this.along(last) + axle / POINT_SPACING, this.along(this.road) + axle / POINT_SPACING, lateral, trackWidth / 2)
      if (!kind) continue
      const strength = roadDetails.bumps[kind]
      const heard = kind === 'joint' || kind === 'cover' ? 'clank' : 'strip'
      this.contact[heard] = Math.max(this.contact[heard], strength)
      this.rattle = Math.max(this.rattle, strength)
    }
  }

  /** Road points from the start of the road, with what lies between two of them. */
  private along({ track, index, distance }: RoadPosition): number {
    return index + (distance - track.distanceAt(index)) / POINT_SPACING
  }

  /** Snow and earth hide it. */
  private findCoating(): number {
    const { track, index, lateral } = this.road
    return this.onRoad && this.isStanding && isCoated(track, index, lateral) ? (1 - (this.weather.cover ?? 0)) * (1 - this.dirt) : 0
  }

  /** Metres of a gutter under a spot. */
  private gutterDepthAt({ x, z }: Vector3): number {
    const { track, index, lateral, dirX, dirZ } = this.road
    return this.isInGutter(track, index, lateral + (z - this.z) * dirX - (x - this.x) * dirZ) ? roadDetails.gutter.depth : 0
  }

  private isInGutter(track: Track, index: number, lateral: number): boolean {
    const side = lateral < 0 ? -1 : 1
    const beyond = Math.abs(lateral) - (side < 0 ? track.left : track.right)[index]!
    const { from, to } = roadDetails.gutter
    return beyond > from && beyond < to && !track.isMouth(index, side) && track.hasGutter(index, side)
  }

  /** Whether the wheels of one side are in a gutter. */
  private findGutter(): number {
    const { track, index, lateral } = this.road
    if (!this.onRoad || !this.isStanding) return 0
    for (const side of [-1, 1] as const) {
      if (!this.isInGutter(track, index, lateral + (side * this.spec.dimensions.trackWidth) / 2)) continue
      this.gutterSide = side
      return 1
    }
    return 0
  }

  /** The wheels in a gutter on the inside of a bend hold the car, 0 to 1: `way` is 1 towards the end of the road. */
  private hookOf(steer: number, way: number): number {
    const [from, full] = roadDetails.gutter.speed
    return steer * this.gutterSide * way < 0 ? this.gutter * MathUtils.smoothstep(this.speed, from, full) : 0
  }

  /** Radians per second that keep the car along the gutter, whatever the wheel asks for beyond that. Positive to the left. */
  private yawAlongGutter(way: number): number {
    const { track, index, dirX, dirZ } = this.road
    const headingOf = ([x, z]: [number, number]) => Math.atan2(-x * way, -z * way)
    const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle))
    const reach = 3
    const bend = wrap(headingOf(track.directionAt(Math.min(track.points.length - 1, index + reach))) - headingOf(track.directionAt(Math.max(0, index - reach))))
    const inwards = -this.gutterSide * way
    const turn = (bend * way * this.speed) / (2 * reach * POINT_SPACING)
    // A tyre must slide a little to pull the car round: the nose points that much further in.
    const nose = NOSE_IN_GUTTER + Math.max(0, turn * inwards) / this.spec.handling.grip
    return turn + wrap(headingOf([dirX, dirZ]) + inwards * nose - this.heading) * GUTTER_TURN
  }

  private wearOut(dt: number): void {
    const { speed } = this
    const isDown = this.isStanding
    const slide = this.isLocked ? 1 : (Math.abs(this.slideSpeed) - RUBBER.from) / (RUBBER.full - RUBBER.from)
    this.strain.step(dt, {
      speed,
      cornering: isDown ? this.cornering : 0,
      slide: isDown && !this.road.onGrass ? MathUtils.clamp(slide, 0, 1) : 0,
      braking: isDown ? this.pedal : 0,
      wet: this.road.track.isInTunnel(this.road.index) ? 0 : (this.weather.wet ?? 0),
    })
  }

  /** Water and ice under the left and the right wheels. */
  private findPatches(): [puddle: number, ice: number] {
    const { track, index, lateral, onGrass, dirX, dirZ } = this.road
    const { puddles, ice } = this.weather
    if (onGrass || !this.isStanding || !(puddles || ice)) return [0, 0]
    const half = this.spec.dimensions.trackWidth / 2
    const frost = ice ? frostAt(track, index) : 0
    const [left, right] = [-half, half].map((side) => {
      const [x, z] = [this.x - dirZ * side, this.z + dirX * side]
      return [puddleAt(track, index, lateral + side, x, z, puddles), iceAt(frost, x, z, ice)] as const
    }) as [readonly [number, number], readonly [number, number]]
    return [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2]
  }

  /** Dead leaves under the car. Snow hides them. */
  private findLeaves(): number {
    const { track, index, lateral, onGrass } = this.road
    const { fallen = 0, cover = 0 } = this.weather
    return onGrass || !this.isStanding ? 0 : litterAt(track, index, lateral, fallen) * (1 - cover)
  }

  /** Left by the dead leaves: 1 without any. */
  private get leafGrip(): number {
    const [dry, wet] = this.spec.handling.deadLeaves
    return 1 - MathUtils.lerp(dry, wet, this.weather.wet ?? 0) * this.leaves
  }

  /** How much the tyres float on the water, 0 to 1: it takes a puddle and speed. */
  private get floating(): number {
    const { from, full } = this.spec.handling.aquaplaning
    return this.puddle * MathUtils.smoothstep(this.speed, from, full)
  }

  /** Finds the closest road again, after a drive across the country. */
  relocate(): void {
    this.road = this.network.nearest(this.x, this.z)
  }

  /** Runs into something light: it takes a little speed, and never turns nor lifts the car. `mass`: kg. */
  knock(mass: number, strength: number, sound: 'crack' | 'plastic'): void {
    const { jolt, bodies } = this.world
    const loss = this.velocity.clone().multiplyScalar(-mass)
    const impulse = new jolt.Vec3(loss.x, 0, loss.z)
    bodies.AddImpulse(this.chassis.body.GetID(), impulse)
    jolt.destroy(impulse)
    this.contact[sound] = Math.max(this.contact[sound], strength)
    this.rattle = Math.max(this.rattle, strength)
  }

  /** What the bodywork touched since the last call. */
  takeContact(): Contact {
    const { contact } = this
    this.contact = { ...NO_CONTACT }
    return contact
  }

  /** Hits that marked the bodywork since the last call. */
  takeBlows(): Blow[] {
    const { blows } = this
    this.blows = []
    return blows
  }

  /** How fast the tyres rub instead of rolling: m/s for the worst one, the same from 0 to 1, and whether the handbrake holds the rear ones. */
  readTyres(): { slip: number; slide: number; isLocked: boolean } {
    const { bodies } = this.world
    const { body, constraint, controller } = this.chassis
    const isLocked = controller.GetHandBrakeInput() > 0
    let slip = 0
    WHEELS.forEach((_, i) => {
      const wheel = constraint.GetWheel(i)
      if (!wheel.HasContact()) return
      const lateral = wheel.GetContactLateral()
      const along = wheel.GetContactLongitudinal()
      // Of the car above the tyre. The wheel itself only knows the speed of the ground, which never moves.
      const [x, y, z] = xyz(bodies.GetPointVelocity(body.GetID(), wheel.GetContactPosition()))
      const across = x * lateral.GetX() + y * lateral.GetY() + z * lateral.GetZ()
      const rolling = x * along.GetX() + y * along.GetY() + z * along.GetZ()
      const spin = wheel.GetAngularVelocity() * this.spec.dimensions.wheelRadius
      slip = Math.max(slip, Math.hypot(across, spin - rolling))
    })
    return { slip, slide: MathUtils.clamp((slip - GRIP_LIMIT) / (FULL_SLIDE - GRIP_LIMIT), 0, 1), isLocked }
  }

  /**
   * For the foot on the brake. `pressure`: how hard it pushes. `load`: what the tyres are asked for, braking and turning together, as a
   * share of what they can give on this road. From 1, the wheels would lock without the ABS.
   */
  readBraking(): { pressure: number; load: number } {
    if (!this.pedal || !this.isStanding || this.speed < ROLLING) return { pressure: 0, load: 0 }
    const soil = this.road.onGrass ? SOILS[this.road.soil].grip : 1
    return { pressure: this.pedal, load: Math.hypot(this.pedal, TURNING * this.cornering) / (soil * this.roadGrip * this.leafGrip * this.strain.grip) }
  }

  /** Pedals and front wheels. */
  private drive({ throttle, brake, steer, handbrake }: Controls): void {
    const speed = this.forwardSpeed
    const pull = throttle - brake
    // The pedal against the way the car goes is the brake.
    const isBraking = pull * speed < 0 && Math.abs(speed) > STOPPED
    const isParked = pull === 0 && this.speed < STOPPED
    const room = pull < 0 ? Math.min(1, Math.max(0, this.spec.handling.reverseSpeed + speed)) : 1 // up to the reverse speed
    // On a wet road, the brakes give what the tyres can take, as with an ABS: the car keeps steering. The engine may spin the wheels.
    const grip = this.roadGrip
    const pedal = isParked ? 1 : isBraking ? Math.abs(pull) * grip * this.leafGrip * this.strain.braking : 0
    this.pedal = isBraking ? Math.abs(pull) : 0
    this.isLocked = handbrake && this.speed > ROLLING
    this.chassis.setTraction(grip < 1 && !isBraking && !isParked ? this.spec.handling.traction * grip : Infinity)
    this.chassis.controller.SetDriverInput(isBraking ? 0 : pull * room, -this.wheelAngle(steer) / MAX_STEER, pedal, Number(handbrake))
  }

  /** The front wheels point where the front of the car goes: into the bend, or against a drift. */
  private wheelAngle(steer: number): number {
    const { handling, dimensions } = this.spec
    const speed = this.forwardSpeed
    const angle =
      Math.abs(speed) < ROLLING
        ? steer * Math.atan(dimensions.wheelbase / handling.turnRadius)
        : Math.atan((this.yawRate * dimensions.wheelbase) / 2 / speed - this.slideSpeed / Math.abs(speed))
    return Math.min(MAX_STEER, Math.max(-MAX_STEER, angle))
  }

  /** Turns the car and limits its slide, following `Handling`. Nothing in the air. */
  private handle(dt: number, { throttle, brake, steer, handbrake }: Controls): void {
    const { jolt, bodies } = this.world
    const { body, setSideways } = this.chassis
    const { held } = this
    const { handling } = this.spec
    const { speed, forwardSpeed: forward, slideSpeed: sideways } = this
    const isLeaving = throttle + brake > 0 && this.isSteeredOff(steer)
    const isHandled = this.isStanding && (speed > ROLLING || isLeaving) && this.up.y > 0.5 && this.sinceRam > STUNNED
    setSideways(!isHandled)

    // Drift: started by the handbrake, or by braking into a bend; ends when the car straightens.
    const isTurning = Math.abs(steer) > 0.5
    if (speed < DRIFT_MIN_SPEED) this.drifting = false
    else if (isTurning && (handbrake || (brake > 0.5 && speed > this.spec.handling.driftBraking))) this.drifting = true
    else if (Math.abs(Math.atan2(sideways, Math.abs(forward))) < DRIFT_END_ANGLE) this.drifting = false
    this.cornering = 0
    if (!isHandled) return

    // Tight at low speed, limited by the tyres at high speed. A bend banked inwards holds the car better.
    const soil = this.road.onGrass ? SOILS[this.road.soil] : null
    const grip = (soil?.grip ?? 1) * this.roadGrip * this.leafGrip * this.strain.grip
    const way = Math.sign(this.velocity.x * this.road.dirX + this.velocity.z * this.road.dirZ) || 1
    const hook = forward > 0 ? this.hookOf(steer, way) : 0
    const limit = grip * (this.drifting ? handling.driftCornering : handling.cornering) * (1 + roadDetails.gutter.hold * hook) + GRAVITY * this.road.bank * steer
    let yaw = steer * Math.min(Math.max(speed, isLeaving ? LEAVING.turnsAs : 0) / handling.turnRadius, limit / speed) * (forward < 0 ? -1 : 1)
    if (hook > 0) {
      // The far edge of the gutter: no further in than the road goes. Steering less, or the other way, leaves it.
      const most = this.yawAlongGutter(way)
      if ((yaw - most) * Math.sign(steer) > 0) yaw = MathUtils.lerp(yaw, most, hook)
    }
    this.cornering = Math.min(1, Math.abs(this.yawRate * speed) / handling.cornering)
    let turn = (yaw - this.yawRate) * (1 - Math.exp(-handling.steerResponse * dt))
    // Only when it runs into the wall: or the wall would hold a car that turns away.
    if (this.wall.lengthSq() && this.forward.dot(this.wall) * Math.sign(forward || 1) < 0) turn += this.angleToWall() * RAIL_TURN - this.yawRate * (1 - Math.exp(-RAIL_TURN * dt))

    // Tyres absorb sideways speed; the arcade part is giving some of it back as forward speed.
    const most = grip * handling.tyreLimit * dt
    const loss = sideways * (1 - Math.exp(-grip * (this.drifting ? handling.driftGrip : handling.grip) * dt))
    const slide = sideways - Math.min(most, Math.max(-most, loss))
    const kept = Math.sqrt(Math.max(0, forward ** 2 + sideways ** 2 - slide ** 2))
    let gain = forward > 0 ? (kept - forward) * handling.driftKeepSpeed : 0
    if (this.sinceWall < RUBBING && !isLeaving) gain -= forward * (1 - Math.exp(-RAIL_DRAG * dt))
    gain -= forward * (1 - Math.exp(-handling.aquaplaning.drag * this.floating * dt))
    gain -= forward * (1 - Math.exp(-roadDetails.gutter.drag * this.gutter * dt))
    if (soil) gain -= forward * (1 - Math.exp(-soil.drag * dt))

    const { mass } = this.spec.physics
    const push = (direction: Vector3, change: number, height: number) => {
      const impulse = new jolt.Vec3(...direction.clone().multiplyScalar(change * mass * held).toArray())
      const at = new jolt.RVec3(...this.position.clone().addScaledVector(this.up, height).toArray())
      bodies.AddImpulse(body.GetID(), impulse, at)
      jolt.destroy(impulse)
      jolt.destroy(at)
    }
    const wind = this.road.track.isInTunnel(this.road.index) ? 0 : this.weather.gust.dot(this.right) * dt
    push(this.right, slide - sideways + wind, this.spec.physics.suspension.rollCentre) // below the centre of mass: the car leans a little
    push(this.forward, gain, this.spec.physics.centreOfMass)
    if (hook > 0) {
      const inside = this.scratch.set(-this.road.dirZ, 0, this.road.dirX).multiplyScalar(this.gutterSide)
      const going = this.velocity.dot(inside)
      // Its far edge stops the wheels. The near one only holds them back: too fast, they climb over it.
      const change = going > 0 ? -going * (1 - Math.exp(-GUTTER_STOP * dt)) : Math.min(-going, roadDetails.gutter.edge * dt)
      push(inside, change * hook, this.spec.physics.suspension.rollCentre)
    }
    if (isLeaving) push(this.lastWall, Math.max(0, LEAVING.speed - this.velocity.dot(this.lastWall)) * (1 - Math.exp(-LEAVING.rate * dt)), this.spec.physics.suspension.rollCentre)
    const spin = body.GetAngularVelocity()
    const change = this.up.clone().multiplyScalar(turn * held)
    const next = new jolt.Vec3(spin.GetX() + change.x, spin.GetY() + change.y, spin.GetZ() + change.z)
    bodies.SetAngularVelocity(body.GetID(), next)
    jolt.destroy(next)
  }

  /** Along a wall, whether the wheels point away from it. */
  private isSteeredOff(steer: number): boolean {
    if (this.sinceWall >= RUBBING || Math.abs(steer) < 0.2) return false
    return steer * this.lastWall.dot(this.right) < 0 || Math.abs(this.lastWall.dot(this.forward)) > NOSE_IN
  }

  /** Radians to turn to run along the wall it touches. */
  private angleToWall(): number {
    const along = Math.atan2(-this.wall.z, this.wall.x) // one of its two directions
    const error = Math.atan2(Math.sin(along - this.heading), Math.cos(along - this.heading))
    return Math.abs(error) > Math.PI / 2 ? error - Math.sign(error) * Math.PI : error
  }

  private read(): void {
    const { body, constraint } = this.chassis
    const { jolt } = this.world
    this.position.set(...xyz(body.GetPosition()))
    const r = body.GetRotation()
    this.rotation.set(r.GetX(), r.GetY(), r.GetZ(), r.GetW())
    this.velocity.set(...xyz(body.GetLinearVelocity()))
    this.forward.copy(FORWARD).applyQuaternion(this.rotation)
    this.right.copy(RIGHT).applyQuaternion(this.rotation)
    this.up.copy(UP).applyQuaternion(this.rotation)
    this.yawRate = this.up.dot(this.scratch.set(...xyz(body.GetAngularVelocity())))
    this.held = WHEELS.filter((_, i) => constraint.GetWheel(i).HasContact()).length / WHEELS.length
    this.heading = Math.atan2(-this.forward.x, -this.forward.z)
    const [right, up] = [RIGHT, UP].map((axis) => new jolt.Vec3(axis.x, axis.y, axis.z)) as [Vec3, Vec3]
    this.wheels.forEach(({ position, rotation }, i) => {
      const transform = constraint.GetWheelLocalTransform(i, right, up)
      position.set(...xyz(transform.GetTranslation()))
      const q = transform.GetQuaternion()
      rotation.set(q.GetX(), q.GetY(), q.GetZ(), q.GetW())
    })
    jolt.destroy(right)
    jolt.destroy(up)
  }

  /**
   * Goes on through what gives way. The engine only knows things that hold: what they did to the car is undone,
   * then the steel pushes back as much as it can. `velocity` is still the one from before the hit.
   */
  private ram(spin: [number, number, number], dt: number): void {
    const { jolt, bodies } = this.world
    const { velocity } = this
    const { mass, centreOfMass } = this.spec.physics
    const pushes: { impulse: Vector3; point: Vector3 }[] = []
    const body = this.chassis.body.GetID()
    const next = new Vector3(...xyz(bodies.GetLinearVelocity(body)))
    for (const [surface, hit] of this.rammed) {
      const { id, normal, point } = hit
      const impulse = this.world.yielding(surface)!.hit({ id, point, normal, velocity, mass, dt })
      if (impulse === null) {
        this.mark(hit, -velocity.dot(normal) - this.spec.damage.withstands)
        continue
      }
      this.mark(hit, impulse.length() / mass)
      this.sinceRam = 0
      next.addScaledVector(normal, velocity.dot(normal) - next.dot(normal))
      pushes.push({ impulse, point })
    }
    if (!pushes.length) return
    const [linear, angular] = [new jolt.Vec3(...next.toArray()), new jolt.Vec3(...spin)]
    bodies.SetLinearAndAngularVelocity(body, linear, angular)
    for (const { impulse, point } of pushes) {
      const push = new jolt.Vec3(...impulse.toArray())
      const at = new jolt.RVec3(point.x, this.position.y + centreOfMass, point.z) // at this height, the car turns without tipping over
      bodies.AddImpulse(body, push, at)
      for (const object of [push, at]) jolt.destroy(object)
    }
    for (const object of [linear, angular]) jolt.destroy(object)
  }

  /** Notes the hardest hit of the step. */
  private mark({ surface, normal, points }: Pick<Hit, 'surface' | 'normal' | 'points'>, speed: number): void {
    if (speed <= (this.blow?.speed ?? 0)) return
    const back = this.rotation.clone().invert()
    const box = new Box3().setFromPoints(points.map((point) => point.clone().sub(this.position).applyQuaternion(back)))
    const push = normal.clone().applyQuaternion(back)
    if (Math.abs(push.y) < FLAT) {
      // Walls, trees, poles and rails stand up: the whole height of the metal takes it.
      box.min.y = 0
      box.max.y = this.spec.dimensions.height
    }
    // The engine often finds one corner first.
    const isNarrow = surface === 'tree' || surface === 'pole'
    const { width, length } = this.spec.dimensions
    if (!isNarrow && Math.abs(push.z) > SQUARE) [box.min.x, box.max.x] = [-width / 2, width / 2]
    if (!isNarrow && Math.abs(push.x) > SQUARE) [box.min.z, box.max.z] = [-length / 2, length / 2]
    if (push.y < FLAT) this.blow = { box, push, speed } // the floor of the car does not show
  }

  /** `velocity` is still the one from before the hit. */
  private touch({ surface, id, normal, point, points, isNew }: Touch): void {
    const { velocity, contact } = this
    const into = Math.max(0, -velocity.dot(normal))
    const along = Math.sqrt(Math.max(0, velocity.lengthSq() - velocity.dot(normal) ** 2))
    const isWall = surface === 'wall' || surface === 'rail'
    const isRammed = this.world.yielding(surface)?.holds(into, id) === false
    if (isNew && !isRammed && surface !== 'debris') this.mark({ surface, normal, points }, into - this.spec.damage.withstands)
    if (normal.y > FLAT && !isWall) {
      contact.floor = Math.max(contact.floor, along)
      return
    }
    if (isNew && this.sinceRam > STUNNED) contact.impact = Math.max(contact.impact, into)
    if (isWall) {
      contact.scrape = Math.max(contact.scrape, along)
      contact.at = (contact.at ?? new Vector3()).copy(point)
    }
    if (isRammed) this.rammed.set(surface, { surface, id, normal: normal.clone().setY(0).normalize(), point: point.clone(), points: [...points] })
    else if (isWall) this.wall.copy(normal)
  }
}

type Quat = [number, number, number, number]
type Vec3 = InstanceType<World['jolt']['Vec3']>

const xyz = (v: { GetX(): number; GetY(): number; GetZ(): number }): [number, number, number] => [v.GetX(), v.GetY(), v.GetZ()]

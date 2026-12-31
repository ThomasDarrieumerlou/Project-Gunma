import { MathUtils, Quaternion, Vector3, type PerspectiveCamera } from 'three'
import type { Car } from '../car'
import { cameraSettings, type CameraSettings, type ViewId } from './cameraSettings'

const { clamp, damp, degToRad, lerp, smoothstep } = MathUtils
const G = 9.81
const JUMP = 8 // metres in one frame: the car was put somewhere else
const HARD = 3 * G // m/s²: more than tyres can do, so it is a hit or a landing
const UP = new Vector3(0, 1, 0)
const GRASS_SPEED = 20 // m/s: full shaking on the grass

/** What it needs to know of the car. */
export type Filmed = Pick<Car, 'position' | 'rotation' | 'velocity' | 'heading' | 'forwardSpeed' | 'road'> & Partial<Pick<Car, 'roughness' | 'rattle'>> & { spec: Pick<Car['spec'], 'dimensions' | 'look'> }

/** A value that eases in and out towards its target, and never goes past it. */
class Eased {
  value = 0
  private middle = 0

  update(target: number, seconds: number, delta: number): void {
    // Two in a row: the first one alone would start at once.
    this.middle = damp(this.middle, target, 4 / seconds, delta)
    this.value = damp(this.value, this.middle, 4 / seconds, delta)
  }

  reset(value = 0): void {
    this.value = this.middle = value
  }
}

/** Follows the car, or rides on it, and feels what it feels: speed, acceleration, braking, bends, rough ground and hits. */
export class CarCamera {
  view: ViewId = 'chase'
  private heading = 0
  /** Metres from the car up to the ground under the camera. */
  private rise = 0
  /** Forces on the car, in g: forwards, and to its right. */
  private readonly surge = new Eased()
  private readonly bend = new Eased()
  /** Braking hard for a while, 0 to 1. */
  private readonly hardBraking = new Eased()
  private readonly speed = new Eased()
  /** What is left of the last hits, 0 to 1. */
  private shock = 0
  /** Degrees the view shakes by. */
  private roughness = 0
  private time = 0
  /** How the car leans and pitches, without its bumps, and which way it faces. */
  private readonly tilt = new Quaternion()
  private readonly facing = new Quaternion()
  private isPlaced = false
  /** Radians the player turned it: to the left, and towards the sky, or higher above the car. And seconds since then. */
  private readonly turned = { side: 0, up: 0, since: 0 }
  private readonly lastPosition = new Vector3()
  private readonly lastVelocity = new Vector3()
  private readonly change = new Vector3()
  private readonly lean = new Quaternion()
  private readonly target = new Vector3()

  constructor(
    private readonly camera: PerspectiveCamera,
    /** Height of the ground off the roads. */
    private readonly groundAt: (x: number, z: number, onSlope: number) => number,
    private readonly settings: CameraSettings = cameraSettings,
  ) {}

  /** 0 to 1: how much of the sides the eyes lose at very high speed. */
  get tunnel(): number {
    const { fast, tunnel } = this.settings
    return smoothstep(this.speed.value, fast, tunnel.full)
  }

  /** 0 to 1: how much the speed itself is felt. */
  get rush(): number {
    const [from, to] = this.settings.rush
    return smoothstep(this.speed.value, from!, to!)
  }

  /** On the car, in g, smoothed: forwards, and to its right. */
  get forces(): { push: number; side: number } {
    return { push: this.surge.value, side: this.bend.value }
  }

  /** Height on the picture of where the road vanishes, 0 to 1. */
  get horizon(): number {
    if (this.view === 'chase') return 0.62 // it looks down at the car
    const { fov } = this.camera
    return 0.5 + (0.5 * Math.tan(degToRad(this.settings.onboard[this.view].pitch))) / Math.tan(degToRad(fov / 2))
  }

  /** 1 while it looks where the car goes, 0 once the player turned it aside: the effects of speed are made for the road ahead. */
  get ahead(): number {
    return 1 - smoothstep(Math.hypot(this.turned.side, this.turned.up), degToRad(5), degToRad(35))
  }

  /** The player turns it: degrees to the right, and down. */
  swing(right: number, down: number): void {
    if (!right && !down) return
    const { turned } = this
    const { side, up, down: low } = this.settings.look.limits[this.view]
    const isBehind = this.view === 'chase'
    turned.side = clamp(turned.side - degToRad(right), -degToRad(side), degToRad(side))
    if (isBehind) turned.side = angleBetween(0, turned.side) // back by the short way
    // From behind, looking down is rising above the car.
    turned.up = clamp(turned.up + degToRad(isBehind ? down : -down), -degToRad(low), degToRad(up))
    turned.since = 0
  }

  /** 0 to 1. */
  private get fast(): number {
    return Math.min(1, this.speed.value / this.settings.fast)
  }

  /** Straight behind the car at the next frame, at rest: after it was put somewhere. */
  reset(): void {
    this.isPlaced = false
    this.turned.side = this.turned.up = 0
  }

  update(car: Filmed, delta: number): void {
    if (!this.isPlaced || this.lastPosition.distanceTo(car.position) > JUMP) this.place(car)
    this.feel(car, delta)
    this.turn(car, delta)
    this.comeBack(car, delta)

    if (this.view === 'chase') this.follow(car, delta)
    else this.ride(car, this.view, delta)
    this.camera.fov -= this.tunnel * this.settings.tunnel.fov
    this.camera.updateProjectionMatrix()

    this.isPlaced = true
    this.lastPosition.copy(car.position)
    this.lastVelocity.copy(car.velocity)
  }

  /** From behind. */
  private follow(car: Filmed, delta: number): void {
    const { camera, settings, fast } = this
    const { gap, height, fov, surge, bend } = settings
    const [push, side] = [this.surge.value, this.bend.value]
    const { length, height: roof } = car.spec.dimensions
    const { x, y, z } = car.position
    const { turned } = this
    const heading = this.heading + turned.side
    const straight = length / 2 + lerp(gap[0]!, gap[1]!, fast) + push * surge.gap - this.hardBraking.value * settings.hardBraking.gap
    // On a sphere around the roof, where it looks.
    const over = roof * 0.15 + lerp(height[0]!, height[1]!, fast)
    const [radius, angle] = [Math.hypot(straight, over), Math.atan2(over, straight) + turned.up]
    const distance = radius * Math.cos(angle)
    const [behindX, behindZ] = [Math.sin(heading) * distance, Math.cos(heading) * distance]

    const { slope, bank, dirX, dirZ, isBeside } = car.road
    const onSlope = y + (behindX * dirX + behindZ * dirZ) * slope + (behindZ * dirX - behindX * dirZ) * bank
    // Off the road, what is behind: the slope under the car changes from one piece of a car park to the next.
    const ground = isBeside ? this.groundAt(x + behindX, z + behindZ, onSlope) : onSlope
    this.rise = this.isPlaced ? damp(this.rise, ground - y, 6, delta) : ground - y

    const up = Math.max(settings.look.above, roof * 0.85 + radius * Math.sin(angle))
    camera.position.set(x + behindX, y + this.rise + up, z + behindZ)
    const aim = side * bend.aim
    camera.lookAt(this.target.set(x + Math.cos(heading) * aim, y + roof * 0.85, z - Math.sin(heading) * aim))
    camera.rotateX(degToRad(push * surge.pitch + this.shake(0)))
    camera.rotateY(degToRad(this.shake(1)))
    camera.rotateZ(degToRad(-side * bend.roll + this.shake(2)))
    camera.fov = lerp(fov[0]!, fov[1]!, fast)
  }

  /** From the hood or the seat of the driver: it turns with the car at once, and evens out the bumps. */
  private ride({ position, rotation, heading, spec }: Filmed, view: Exclude<ViewId, 'chase'>, delta: number): void {
    const { camera, settings: { onboard } } = this
    const { fov, pitch } = onboard[view]
    const { length, width, height } = spec.dimensions
    const [push, side] = [this.surge.value, this.bend.value]
    let look = 0
    if (view === 'hood') {
      const [along, up] = spec.look.cabin[0]
      camera.position.set(0, up * height + onboard.hood.above, (along - 0.5) * length - onboard.hood.ahead)
    } else {
      const { head } = onboard
      const { along, up, across } = spec.look.eyes
      camera.position.set((across * width) / 2 - side * head.bend, up * height, (along - 0.5) * length + push * head.surge)
      look = -side * head.look
    }
    camera.position.applyQuaternion(rotation).add(position)
    this.facing.setFromAxisAngle(UP, heading)
    const tilt = this.lean.copy(this.facing).invert().multiply(rotation)
    this.tilt.slerp(tilt, this.isPlaced ? 1 - Math.exp(-delta * onboard.steady) : 1)
    camera.quaternion.copy(this.facing).multiply(this.tilt)
    camera.rotateY(degToRad(look + this.shake(1)) + this.turned.side)
    camera.rotateX(degToRad(this.shake(0) - pitch) + this.turned.up)
    camera.rotateZ(degToRad(this.shake(2)))
    camera.fov = lerp(fov[0]!, fov[1]!, this.fast)
  }

  private place(car: Filmed): void {
    this.isPlaced = false
    this.heading = car.heading
    this.lastVelocity.copy(car.velocity)
    this.shock = 0
    this.speed.reset(car.velocity.length())
    this.surge.reset()
    this.bend.reset()
    this.hardBraking.reset()
  }

  /** Reads the forces in how the velocity changed, whatever caused it: engine, brakes, gear change, wall or landing. */
  private feel({ velocity, heading, road, roughness = 0, rattle = 0 }: Filmed, delta: number): void {
    if (delta <= 0) return
    const { change, settings } = this
    const { shake } = settings
    change.subVectors(velocity, this.lastVelocity)
    const hit = Math.max(0, change.length() - HARD * delta)
    this.shock = clamp(this.shock - delta / shake.calm + hit / shake.worst, 0, 1)

    const [sin, cos] = [Math.sin(heading), Math.cos(heading)]
    const force = (along: number) => clamp(along / delta / G, -1, 1)
    this.surge.update(force(-change.x * sin - change.z * cos), settings.settle, delta)
    this.bend.update(force(change.x * cos - change.z * sin), settings.settle, delta)

    const { from, settle } = settings.hardBraking
    this.hardBraking.update(smoothstep(-this.surge.value, from, 0.9), settle, delta)

    const speed = velocity.length()
    this.speed.update(speed, settings.settle, delta)
    this.time += delta
    const rough = (road.onGrass ? shake.grass : shake.road * roughness) * Math.min(1, speed / GRASS_SPEED)
    this.roughness = shake.speed * this.rush + rough + shake.strip * rattle * Math.min(1, speed / GRASS_SPEED) + shake.impact * this.shock ** 2
  }

  private turn({ heading, velocity, forwardSpeed }: Filmed, delta: number): void {
    // Where it goes means nothing when it hardly moves, or in reverse.
    const share = this.settings.drift * clamp((forwardSpeed - 3) / 5, 0, 1)
    const aim = heading + share * angleBetween(heading, Math.atan2(-velocity.x, -velocity.z))
    this.heading += angleBetween(this.heading, aim) * (1 - Math.exp(-this.settings.follow * delta))
  }

  /** Left alone, it looks at the road again. Not while the car stands still: the player may be looking at it. */
  private comeBack({ velocity }: Filmed, delta: number): void {
    const { turned, settings: { look: { stays, back, from } } } = this
    turned.since += delta
    if (turned.since < stays || velocity.length() < from) return
    turned.side = damp(turned.side, 0, back, delta)
    turned.up = damp(turned.up, 0, back, delta)
  }

  /** Degrees around one axis. Waves that never fall in step look random, and stay smooth at any frame rate. */
  private shake(axis: number): number {
    const t = this.time * 2 * Math.PI
    return this.roughness * (0.6 * Math.sin(t * (7.3 + axis * 1.7) + axis) + 0.4 * Math.sin(t * (12.1 - axis * 1.3) + 2 * axis))
  }
}

/** Radians to turn from one heading to the other, the short way. */
function angleBetween(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from))
}

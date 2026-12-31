import { Group, Matrix4, Quaternion, Vector3, type InstancedMesh } from 'three'
import type { Car } from '../car'
import type { PolePart } from '../poles/Poles'
import { createClutterModels } from '../scenery/clutterModels'
import { scatter } from '../scenery/instances'
import type { Placed } from './placing'
import { clutterKinds, stormSettings, worksSettings, type ClutterKind } from './settings'

const CELL = 12 // metres: only the things of the squares around the car can be touched
const GRAVITY = 9.81
const TYRE = 0.12 // metres on each side of the middle of a wheel
const AXLE = 0.35 // metres before and after it
const BOUNCE = 0.3
const RUBS = 2.5 // share of the speed lost per second on the ground
const AGAIN = 0.4 // seconds before the same thing can be hit again
const LOOKS = 80 // things looked at per picture, to come or to go
const HIDDEN = new Matrix4().makeScale(0, 0, 0)
const [UP, AXIS] = [new Vector3(0, 1, 0), new Vector3(1, 0, 0)]

interface Thing extends Placed {
  parts: PolePart[]
  /** Of its middle. */
  at: Vector3
  turn: Quaternion
  isShown: boolean
  /** Thrown: how it moves, and how long since the car touched it. */
  flight: { velocity: Vector3; spin: Quaternion; since: number; hasLanded: boolean } | null
  since: number
  cell: string
}

/** What a car needs to be, to knock things over. */
type Hitting = Pick<Car, 'position' | 'rotation' | 'velocity' | 'knock'> & { spec: Pick<Car['spec'], 'dimensions'> }

/**
 * Things that a car throws away: what a storm leaves on the roads, and what stands around road works.
 * They are not in the physics engine: light, they must neither lift the car nor stop it.
 */
export class Clutter {
  readonly root = new Group()
  private readonly things: Thing[]
  private readonly cells = new Map<string, Set<Thing>>()
  private readonly moving = new Set<Thing>()
  /** How many things each mesh shows: none, and it is not drawn. */
  private readonly shown = new Map<InstancedMesh, number>()
  private readonly models = createClutterModels()
  private next = 0
  private isFresh = true
  private readonly last = new Vector3()
  private time = 0

  constructor(places: Placed[]) {
    this.things = places.map((placed) => {
      const { place, kind } = placed
      const at = new Vector3().setFromMatrixPosition(place)
      at.y += clutterKinds[kind].middle
      return { ...placed, parts: [], at, turn: new Quaternion().setFromRotationMatrix(place), isShown: false, flight: null, since: Infinity, cell: '' }
    })
    for (const kind of Object.keys(clutterKinds) as ClutterKind[]) {
      const same = this.things.filter((thing) => thing.kind === kind)
      for (const { geometry, material } of same.length ? this.models[kind] : []) {
        const { meshes, parts } = scatter(geometry, material, same.map(({ place }) => place), clutterKinds[kind].reach)
        same.forEach((thing, i) => thing.parts.push(parts[i]!))
        for (const mesh of meshes) {
          mesh.boundingSphere!.radius += 30 // they fly
          mesh.visible = false
          this.shown.set(mesh, 0)
        }
        this.root.add(...meshes)
      }
    }
    for (const thing of this.things) {
      this.file(thing)
      for (const part of thing.parts) part.mesh.setMatrixAt(part.index, HIDDEN)
    }
  }

  /** Everything back in its place. */
  repair(): void {
    for (const thing of this.things) {
      if (thing.flight === null && thing.since === Infinity) continue
      thing.flight = null
      thing.since = Infinity
      thing.at.setFromMatrixPosition(thing.place).y += clutterKinds[thing.kind].middle
      thing.turn.setFromRotationMatrix(thing.place)
      this.file(thing)
      this.draw(thing)
    }
    this.moving.clear()
    this.isFresh = true
  }

  /** `debris`: how much the storm left, 0 to 1. */
  update(car: Hitting, debris: number, delta: number): void {
    this.time += delta
    this.models.blink((this.time * worksSettings.blinks) % 1 < 0.5)
    if (this.last.distanceTo(car.position) > stormSettings.hidden) this.isFresh = true // the player was moved elsewhere
    this.last.copy(car.position)
    this.comeAndGo(car.position, debris)
    this.hit(car, delta)
    for (const thing of this.moving) this.fly(thing, delta)
  }

  /** A few at each picture, never in front of the player. All at once at the start. */
  private comeAndGo({ x, z }: Vector3, debris: number): void {
    const { things } = this
    for (let k = Math.min(things.length, this.isFresh ? Infinity : LOOKS); k > 0; k--) {
      const thing = things[(this.next = (this.next + 1) % things.length)]!
      const isWanted = thing.luck === null || thing.luck < debris
      if (isWanted === thing.isShown) continue
      if (!this.isFresh && Math.hypot(thing.at.x - x, thing.at.z - z) < stormSettings.hidden) continue
      thing.isShown = isWanted
      for (const { mesh } of thing.parts) {
        const count = this.shown.get(mesh)! + (isWanted ? 1 : -1)
        this.shown.set(mesh, count)
        mesh.visible = count > 0
      }
      this.draw(thing)
    }
    this.isFresh = false
  }

  private hit(car: Hitting, delta: number): void {
    const { position, rotation, velocity, spec: { dimensions: { width, length, trackWidth, wheelbase } } } = car
    const speed = velocity.length()
    if (speed < 0.5) return
    const back = rotation.clone().invert()
    const swept = speed * delta
    const [col, row] = [Math.floor(position.x / CELL), Math.floor(position.z / CELL)]
    for (let c = -1; c <= 1; c++) {
      for (let r = -1; r <= 1; r++) {
        for (const thing of [...(this.cells.get(`${col + c},${row + r}`) ?? [])]) {
          if (!thing.isShown || (thing.flight && thing.flight.since < AGAIN)) continue
          const { radius, isLow, felt, sound, mass, flies } = clutterKinds[thing.kind]
          const spot = thing.at.clone().sub(position).applyQuaternion(back)
          if (Math.abs(spot.y) > 1.5) continue
          const isTouched = isLow
            ? Math.abs(Math.abs(spot.x) - trackWidth / 2) < TYRE + radius && Math.abs(Math.abs(spot.z) - wheelbase / 2) < AXLE + swept / 2
            : Math.abs(spot.x) < width / 2 + radius && Math.abs(spot.z) < length / 2 + radius
          if (!isTouched) continue
          car.knock(mass * flies, felt, sound)
          const aside = new Vector3(Math.sign(spot.x) || 1, 0, 0).applyQuaternion(rotation)
          const thrown = velocity.clone().multiplyScalar(flies * (0.85 + 0.3 * Math.random())).addScaledVector(aside, speed * flies * (0.15 + 0.3 * Math.random()))
          thrown.y = Math.min(6, 0.8 + speed * 0.2 * flies)
          const spin = new Quaternion().setFromAxisAngle(new Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(), Math.min(0.25, speed * 0.015))
          thing.flight = { velocity: thrown, spin, since: 0, hasLanded: false }
          thing.since = 0
          this.moving.add(thing)
        }
      }
    }
  }

  private fly(thing: Thing, delta: number): void {
    const { at, turn, flight, track, kind } = thing
    if (!flight) return
    const { velocity, spin } = flight
    flight.since += delta
    velocity.y -= GRAVITY * delta
    at.addScaledVector(velocity, delta)
    const road = track.locate(at.x, at.z, thing.index)
    thing.index = road.index
    const floor = road.height + clutterKinds[kind].lying
    if (at.y > floor) turn.premultiply(new Quaternion().slerp(spin, Math.min(1, 60 * delta)))
    else {
      at.y = floor
      flight.hasLanded = true
      velocity.y = velocity.y < -1 ? -BOUNCE * velocity.y : 0
      const slows = Math.exp(-RUBS * delta)
      velocity.x *= slows
      velocity.z *= slows
    }
    if (flight.hasLanded) {
      // It ends up on its side, on the way it was turned.
      const ahead = UP.clone().applyQuaternion(turn).setY(0)
      const lying = new Quaternion().setFromAxisAngle(UP, Math.atan2(ahead.x, ahead.z)).multiply(new Quaternion().setFromAxisAngle(AXIS, Math.PI / 2))
      turn.slerp(lying, 1 - Math.exp(-8 * delta))
    }
    if (flight.hasLanded && velocity.length() < 0.3 && flight.since > 1) {
      thing.flight = null
      this.moving.delete(thing)
    }
    this.file(thing)
    this.draw(thing)
  }

  /** Notes in which square it is. */
  private file(thing: Thing): void {
    const cell = `${Math.floor(thing.at.x / CELL)},${Math.floor(thing.at.z / CELL)}`
    if (cell === thing.cell) return
    this.cells.get(thing.cell)?.delete(thing)
    thing.cell = cell
    const cells = this.cells.get(cell)
    if (cells) cells.add(thing)
    else this.cells.set(cell, new Set([thing]))
  }

  private draw({ kind, at, turn, isShown, parts }: Thing): void {
    const matrix = isShown
      ? new Matrix4().compose(at, turn, new Vector3(1, 1, 1)).multiply(new Matrix4().makeTranslation(0, -clutterKinds[kind].middle, 0))
      : HIDDEN
    for (const { mesh, index } of parts) {
      mesh.setMatrixAt(index, matrix)
      mesh.instanceMatrix.needsUpdate = true
    }
  }
}

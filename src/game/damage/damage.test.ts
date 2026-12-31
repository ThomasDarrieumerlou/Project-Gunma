import { Box3, Mesh, Quaternion, SpotLight, Vector3, type Object3D } from 'three'
import { afterEach, expect, it } from 'vitest'
import { Car, type Blow } from '../car'
import { RoadNetwork } from '../network'
import { loadJolt } from '../physics/jolt'
import { World } from '../physics/World'
import { CarModel } from '../scenery/carModel'
import { createRoad } from '../scenery/road'
import { Terrain } from '../scenery/terrain'
import type { RoadData } from '../track'
import { coupe } from '../vehicles/coupe'
import { Bodywork } from './Bodywork'
import { CarDamage } from './CarDamage'

const DT = 1 / 120
const jolt = await loadJolt()
const worlds: World[] = []
afterEach(() => worlds.splice(0).forEach((world) => world.dispose()))

const { length, width, height } = coupe.dimensions
/** Straight into a wall, or into a tree when `half` is small. */
const frontal = (speed: number, half = width / 2, x = 0): Blow => ({
  box: new Box3(new Vector3(x - half, 0.2, -length / 2), new Vector3(x + half, height, -length / 2)),
  push: new Vector3(0, 0, 1),
  speed,
})

const cornersOf = (object: Object3D) => {
  const corners: number[] = []
  object.traverse((child) => {
    if (child instanceof Mesh) for (const value of child.geometry.getAttribute('position').array as Float32Array) corners.push(value)
  })
  return corners
}

it('crumples where it is hit, more at the front than around the cabin', () => {
  const depth = (blow: Blow) => {
    const { body } = new CarModel(coupe)
    const metal = new Bodywork(body, coupe.dimensions, coupe.damage)
    const before = cornersOf(body)
    metal.dent(blow)
    metal.settle()
    const after = cornersOf(body)
    expect(after.every(Number.isFinite)).toBe(true)
    let [front, rear] = [0, 0]
    for (let i = 0; i < before.length; i += 3) {
      const moved = Math.hypot(after[i]! - before[i]!, after[i + 1]! - before[i + 1]!, after[i + 2]! - before[i + 2]!)
      if (before[i + 2]! < 0) front = Math.max(front, moved)
      else rear = Math.max(rear, moved)
    }
    const deepest = metal.crushOf(body)
    metal.repair()
    expect(cornersOf(body)).toEqual(before)
    return { front, rear, deepest }
  }
  const wall = depth(frontal(8))
  expect(wall.front).toBeGreaterThan(0.2)
  expect(wall.rear).toBe(0)
  expect(depth(frontal(100)).deepest).toBeCloseTo(coupe.damage.zones.front.limit, 2)
  const door: Blow = { box: new Box3(new Vector3(-width / 2, 0.2, -0.3), new Vector3(-width / 2, 0.9, 0.3)), push: new Vector3(1, 0, 0), speed: 8 }
  expect(depth(door).deepest).toBeLessThan(wall.deepest * 0.6)
})

it('never tears the metal: corners that touch move together', () => {
  const { body } = new CarModel(coupe)
  const metal = new Bodywork(body, coupe.dimensions, coupe.damage)
  const before = cornersOf(body)
  metal.dent(frontal(10, 0.2, 0.4))
  const after = cornersOf(body)
  const seen = new Map<string, string>()
  for (let i = 0; i < before.length; i += 3) {
    const [from, to] = [before, after].map((list) => list.slice(i, i + 3).map((v) => (v + 0).toFixed(3)).join()) as [string, string]
    const known = (seen.get(from) ?? to).split(',').map(Number)
    to.split(',').forEach((v, k) => expect(Math.abs(Number(v) - known[k]!)).toBeLessThan(0.004))
    seen.set(from, to)
  }
})

/** A road 120 m wide with a rail that never gives way on its right: a wall. */
function crash(kmh: number, degrees = 90) {
  const count = 300
  const fill = <T>(value: T) => new Array<T>(count).fill(value)
  const road: RoadData = {
    names: [{ from: 0, name: 'Test' }],
    points: Array.from({ length: count }, (_, i) => [0, 0, -i]),
    halfWidths: fill(60), banks: fill(0), lanes: fill(2), lanesAhead: fill(1), laneWidths: fill(3), carriageways: fill(6),
    bays: [], sidewalks: [], gutters: [], roadsides: [], delineators: [], signs: [], lamps: [], crossings: [], stopLines: [], marks: [], noOvertaking: [],
    verges: { left: fill([]), right: fill([]) },
    rails: [], walls: [], tunnels: [], bridges: [], mouths: [], openLines: [], under: [], links: [],
  }
  const network = new RoadNetwork([road])
  const terrain = new Terrain({ originX: -200, originZ: -1000, cell: 100, cols: 6, rows: 12, minY: -8, scaleY: 1, holes: [] }, new Uint16Array(72))
  const world = new World(jolt, { terrain, tracks: network.tracks, objects: [createRoad(network.main, terrain)] })
  worlds.push(world)
  world.addTriangles(new Float32Array([30, -1, 0, 30, 3, 0, 30, -1, -300, 30, 3, -300]), [0, 1, 2, 2, 1, 3], 'wall')
  const car = new Car(world, network, coupe)
  const model = new CarModel(coupe)
  const damage = new CarDamage(world, car, model)
  const hit = () => {
    car.placeAt(network.main, 150)
    const angle = (degrees * Math.PI) / 180
    const { chassis } = car as unknown as { chassis: { body: InstanceType<typeof jolt.Body> } }
    const turn = jolt.Quat.prototype.sRotation(new jolt.Vec3(0, 1, 0), -angle)
    const velocity = new jolt.Vec3((Math.sin(angle) * kmh) / 3.6, 0, (-Math.cos(angle) * kmh) / 3.6)
    world.bodies.SetPositionRotationAndVelocity(chassis.body.GetID(), new jolt.RVec3(24, 0.02, -150), turn, velocity, new jolt.Vec3(0, 0, 0))
    for (let t = 0; t < 2.5; t += DT) {
      car.step(DT, { throttle: 0, brake: 0, steer: 0, handbrake: false })
      model.update(car, { throttle: 0, brake: 0, steer: 0, handbrake: false })
      damage.update(DT)
    }
  }
  hit()
  return { car, model, damage, hit }
}

it('keeps no mark of a slow touch', () => {
  const { model, damage } = crash(8)
  expect(damage.stateOf('frontBumper')).toBe('fixed')
  expect(cornersOf(model.body)).toEqual(cornersOf(crash(0).model.body))
})

it('loses its parts one after the other as crashes get harder, then gets them back', () => {
  const states = [20, 30, 70].map((kmh) => {
    const { damage } = crash(kmh)
    const line = (['frontBumper', 'hood', 'rearBumper', 'wing'] as const).map((name) => damage.stateOf(name))
    console.info(`${kmh} km/h into a wall: ${line.join(', ')}`)
    return line
  })
  expect(states[0]![0]).toBe('loose')
  expect(states[1]![0]).toBe('lost')
  expect(states[2]!.slice(0, 2)).toEqual(['lost', 'lost'])
  for (const line of states) expect(line.slice(2)).toEqual(['fixed', 'fixed'])

  const { damage, model } = crash(70)
  const fallen = damage.loose.root.children
  expect(fallen).toHaveLength(2)
  for (const { position } of fallen) {
    expect(position.y).toBeGreaterThan(-0.05) // on the road, not under it
    expect(position.y).toBeLessThan(1.5)
  }
  model.setNight(1)
  const dark = model.brightness
  damage.repair()
  model.setNight(1)
  expect(dark).toBe(0)
  expect(model.brightness).toBeGreaterThan(0)
  expect(damage.loose.root.children).toHaveLength(0)
  expect(cornersOf(model.body)).toHaveLength(cornersOf(new CarDamageFree().body).length)
  const size = new Box3().setFromObject(model.body.clone()).getSize(new Vector3())
  expect(size.z).toBeCloseTo(length, 1)
})

it('puts out the lamps that are hit, front and rear, even when braking', () => {
  const shining = (blow: Blow) => {
    const model = new CarModel(coupe)
    const car = { spec: coupe, velocity: new Vector3(), takeBlows: () => [blow], position: new Vector3(), rotation: new Quaternion(), wheels: [], strain: { brakeHeat: { front: 0, rear: 0 } } } as unknown as Car
    const damage = new CarDamage(worlds.at(-1)!, car, model)
    damage.update(DT)
    model.update(car, { throttle: 0, brake: 1, steer: 0, handbrake: false })
    model.setNight(1)
    const lit = model.lamps.filter(({ mesh }) => mesh.material.emissive.getHex() && mesh.material.emissiveIntensity)
    const list = lit.map(({ isFront, side }) => `${isFront ? 'front' : 'rear'} ${side}`)
    damage.repair()
    expect(model.lamps.every(({ mesh, glow }) => mesh.material.emissive.getHex() === glow)).toBe(true)
    return list
  }
  crash(0) // a world to drop the parts in
  expect(shining(frontal(5))).toEqual(['rear -1', 'rear 1'])
  expect(shining(frontal(5, 0.1, 0.85))).toEqual(['front -1', 'rear -1', 'rear 1'])
  const behind = frontal(5)
  behind.box.translate(new Vector3(0, 0, length))
  behind.push.z = -1
  expect(shining(behind)).toEqual(['front -1', 'front 1'])
})

/** The same car, cut in the same way and never hit. */
class CarDamageFree {
  readonly body = new CarModel(coupe).body
  constructor() {
    new Bodywork(this.body, coupe.dimensions, coupe.damage)
  }
}

it('dents the side that hits', () => {
  const { car } = crash(0)
  car.takeBlows()
  const { model } = crash(60, 25) // slides along the wall, on its right
  let [left, right] = [0, 0]
  const fresh = cornersOf(new CarDamageFree().body)
  cornersOf(model.body).forEach((value, i) => {
    const moved = Math.abs(value - fresh[i]!)
    const x = fresh[i - (i % 3)]!
    if (x > 0) right = Math.max(right, moved)
    else left = Math.max(left, moved)
  })
  expect(right).toBeGreaterThan(0.03)
  expect(right).toBeGreaterThan(left * 1.5)
  expect(new Quaternion().angleTo(model.body.quaternion)).toBe(0)
})

it('lights the road from each side of the car, and from one side once a headlight is broken', () => {
  const model = new CarModel(coupe)
  const beams = () => {
    model.setNight(1)
    const lights = model.root.children.filter((child) => child instanceof SpotLight)
    return lights.map(({ position, target, intensity }) => ({ from: position.x, to: target.position.x, intensity }))
  }
  const [left, right] = beams()
  expect(left!.from).toBeLessThan(-0.4)
  expect(left!.to).toBeLessThan(left!.from) // it leans to its own side
  expect(right!.from).toBeCloseTo(-left!.from)
  expect(right!.to).toBeCloseTo(-left!.to)
  expect(right!.intensity).toBe(left!.intensity)
  model.breakLamp(model.lamps.find(({ isFront, side }) => isFront && side === 1)!)
  expect(beams().map(({ intensity }) => intensity > 0)).toEqual([true, false])
})

import { Box3, MathUtils, Vector3 } from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Car, type Controls } from '../car'
import { RoadNetwork } from '../network'
import { layStates, roadStateAt } from '../roadStates'
import { loadJolt } from '../physics/jolt'
import { World } from '../physics/World'
import { CarModel } from '../scenery/carModel'
import { createRoad } from '../scenery/road'
import { Terrain } from '../scenery/terrain'
import type { RoadData } from '../track'
import { coupe } from './coupe'
import { vehicles, type VehicleSpec } from '.'
import { weatherSettings } from '../weather/settings'

const DT = 1 / 120
const jolt = await loadJolt()

/** A straight road, 8 m wide between two guard rails. */
function straightRoad(slope = 0, length = 3000): RoadData {
  const fill = <T>(value: T) => new Array<T>(length).fill(value)
  return {
    names: [{ from: 0, name: 'Test' }],
    points: Array.from({ length }, (_, i) => [0, -slope * i, -i]),
    halfWidths: fill(4),
    banks: fill(0),
    lanes: fill(2),
    lanesAhead: fill(1),
    laneWidths: fill(3), carriageways: fill(6),
    bays: [],
    sidewalks: [],
    gutters: [], roadsides: [], delineators: [],
    signs: [],
    lamps: [],
    crossings: [], stopLines: [], marks: [],
    noOvertaking: [],
    verges: { left: fill([]), right: fill([]) },
    rails: ([-1, 1] as const).map((side) => ({ from: 0, to: length - 1, side, inner: false, reason: 'mapped', kind: 'beam' })),
    walls: [],
    tunnels: [],
    bridges: [],
    mouths: [],
    openLines: [],
    under: [],
    links: [],
  }
}

/** Room to slide: the same road, 300 m wide and without rails. */
const openField = (): RoadData => ({ ...straightRoad(), halfWidths: new Array<number>(3000).fill(150), rails: [] })

/** Degrees between where the car points and where it goes. */
const slide = (car: Car) => Math.acos(Math.min(1, Math.abs(car.forwardSpeed) / car.speed)) * (180 / Math.PI)

const worlds: World[] = []
afterEach(() => worlds.splice(0).forEach((world) => world.dispose())) // the memory of the engine is fixed

function carOn(road: RoadData, spec: VehicleSpec): Car {
  const network = new RoadNetwork([road])
  // A flat ground far below.
  const terrain = new Terrain({ originX: -100, originZ: -3000, cell: 100, cols: 3, rows: 32, minY: -500, scaleY: 1, holes: [] }, new Uint16Array(96))
  const world = new World(jolt, { terrain, tracks: network.tracks, objects: [createRoad(network.main, terrain)] })
  worlds.push(world)
  const car = new Car(world, network, spec)
  car.placeAt(network.main, 20)
  return car
}

function press(car: Car, seconds: number, controls: Partial<Controls>): void {
  for (let t = 0; t < seconds; t += DT) car.step(DT, { throttle: 0, brake: 0, steer: 0, handbrake: false, ...controls })
}

function drive(spec: VehicleSpec, seconds: number, steer = 0): Car {
  const car = carOn(straightRoad(), spec)
  press(car, seconds, { throttle: 1, steer })
  return car
}

it('gives every vehicle its own id', () => {
  expect(new Set(vehicles.map(({ id }) => id)).size).toBe(vehicles.length)
})

describe.each(vehicles)('$name', (spec) => {
  it.each([3.4, 4.2, 4.6])('stays on its wheels when it brakes hard astride a kerb, %s m from the centre', (offset) => {
    const fill = <T>(value: T) => new Array<T>(600).fill(value)
    const flat = [0, 0, 0, 0, 0]
    const car = carOn({ ...straightRoad(0, 600), rails: [], sidewalks: [{ from: 0, side: 1, widths: fill(2) }], verges: { left: fill(flat), right: fill(flat) } }, spec)
    const { bodies } = worlds[0]!
    const body = car['chassis'].body.GetID()
    bodies.SetPosition(body, new jolt.RVec3(offset, 0.2, -100), jolt.EActivation_Activate)
    press(car, 0.3, {})
    bodies.SetLinearVelocity(body, new jolt.Vec3(0, 0, -50))
    for (let k = 0; k < 40; k++) {
      press(car, 0.05, { brake: 1, steer: k < 12 ? -0.3 : 0 })
      expect(new Vector3(0, 1, 0).applyQuaternion(car.rotation).y).toBeGreaterThan(0.95)
    }
  })

  it('is drawn at its real size, wheels on the ground', () => {
    const { min, max } = new Box3().setFromObject(new CarModel(spec).root)
    const size = max.clone().sub(min)
    const { length, width, height } = spec.dimensions
    expect(size.distanceTo(new Vector3(width, height, length))).toBeLessThan(0.01)
    expect(min.y).toBeCloseTo(0)
  })

  it('has wheels that fit under the body', () => {
    const { length, width, wheelbase, trackWidth, wheelRadius, tyreWidth, groundClearance } = spec.dimensions
    expect(trackWidth + tyreWidth).toBeLessThanOrEqual(width)
    expect(wheelbase + 2 * wheelRadius).toBeLessThan(length)
    expect(groundClearance).toBeLessThan(wheelRadius)
  })

  it('rests on its wheels, and does not roll away on a slope', () => {
    const car = carOn(straightRoad(0.1), spec)
    const start = car.position.clone()
    press(car, 4, {})
    expect(car.position.distanceTo(start)).toBeLessThan(0.15)
    expect(car.takeContact()).toMatchObject({ impact: 0, scrape: 0, floor: 0, jolt: 0, clank: 0, crack: 0, plastic: 0, at: null })
    const { wheelRadius } = spec.dimensions
    for (const { position } of car.wheels) expect(position.y - wheelRadius).toBeCloseTo(0, 1)
  })

  it('goes up the gears, then stops', () => {
    const car = drive(spec, 25)
    console.info(`${spec.name}: ${(car.speed * 3.6).toFixed(0)} km/h after 25 s, gear ${car.gear}, ${car.rpm.toFixed(0)} rpm`)
    expect(car.speed * 3.6).toBeGreaterThan(120)
    expect(car.gear).toBeGreaterThan(2)
    expect(car.readTyres().slip).toBeLessThan(3) // rolls, without a skid
    expect(car.rpm).toBeLessThanOrEqual(spec.physics.engine.maxRpm)
    const before = car.road.distance
    while (car.forwardSpeed > 0.5 && car.road.distance - before < 500) press(car, DT, { brake: 1 })
    expect(car.road.distance - before).toBeLessThan(120)
  })
})

it('drives and collides according to the vehicle', () => {
  const heavy = { ...coupe, physics: { ...coupe.physics, mass: 4000 } }
  expect(drive(heavy, 5).speed).toBeLessThan(drive(coupe, 5).speed * 0.8)

  // Pushed against the rail, a wide car stays further from it.
  const wide = { ...coupe, dimensions: { ...coupe.dimensions, width: 2.5 } }
  for (const spec of [coupe, wide]) {
    const car = drive(spec, 3, 1)
    expect(Math.abs(car.road.lateral)).toBeLessThan(4.15 - spec.dimensions.width / 2 + 0.1)
  }
})

it.each([0, 0.05, 0.12])('reverses away from a rail, on a slope of %d', (slope) => {
  const car = carOn(straightRoad(slope), coupe)
  press(car, 3, { throttle: 1, steer: 1 })
  press(car, 4, { brake: 1 })
  expect(car.forwardSpeed).toBeLessThan(-3)
  expect(car.gear).toBe(-1)
})

it('revs high before each gear, and never falls into weak revs', () => {
  const car = carOn(straightRoad(), coupe)
  let [gear, before] = [car.gear, 0]
  const shifts: number[] = []
  for (let t = 0; t < 14; t += DT) {
    before = car.rpm
    press(car, DT, { throttle: 1 })
    if (car.gear > 1) expect(car.rpm).toBeGreaterThan(3000)
    if (car.gear > gear && gear > 0) shifts.push(before)
    gear = car.gear
  }
  expect(shifts.length).toBeGreaterThan(1)
  expect(Math.min(...shifts)).toBeGreaterThan(5500)
})

it('drifts after a short pull of the handbrake, then straightens up', () => {
  const car = carOn(openField(), coupe)
  while (car.speed < 90 / 3.6) press(car, DT, { throttle: 0.7 })
  press(car, 0.2, { steer: 1 })
  expect(car.drifting).toBe(false)
  press(car, 0.6, { steer: 1, handbrake: true })
  expect(car.drifting).toBe(true)
  let widest = 0
  for (let t = 0; t < 1; t += DT) {
    press(car, DT, { throttle: 1, steer: 1 })
    widest = Math.max(widest, slide(car))
  }
  expect(widest).toBeGreaterThan(15)
  expect(widest).toBeLessThan(35) // held, without a spin
  press(car, 2, { throttle: 1 })
  expect(car.drifting).toBe(false)
  expect(car.speed * 3.6).toBeGreaterThan(70)
})

it('slides after hard braking into a bend, never by itself', () => {
  const widestAfter = (brake: number) => {
    const car = carOn(openField(), coupe)
    while (car.speed < 100 / 3.6) press(car, DT, { throttle: 1 })
    press(car, 0.4, { brake })
    press(car, 0.4, { brake, steer: 1 })
    let widest = 0
    for (let t = 0; t < 1.5; t += DT) {
      press(car, DT, { throttle: 1, steer: 1 })
      widest = Math.max(widest, slide(car))
    }
    press(car, 2, { throttle: 1 })
    expect(slide(car)).toBeLessThan(5) // caught
    return widest
  }
  expect(widestAfter(1)).toBeGreaterThan(15)
  expect(widestAfter(0)).toBeLessThan(5)
})

it.each([
  ['a full lock', { steer: 1, throttle: 1 }],
  ['a pull of the handbrake', { steer: 1, throttle: 1, handbrake: true }],
  ['hard braking', { steer: 1, brake: 1 }],
])('keeps its wheels down at 200 km/h: %s', (_, controls) => {
  // Even without the limit on its lean: the tyres and the springs are enough on a road.
  const { suspension } = coupe.physics
  const car = carOn(openField(), { ...coupe, physics: { ...coupe.physics, suspension: { ...suspension, maxLean: 180 } } })
  const { bodies } = worlds.at(-1)!
  press(car, 0.3, {})
  bodies.SetLinearVelocity(car['chassis'].body.GetID(), new jolt.Vec3(0, 0, -200 / 3.6))
  for (const way of [1, -1, 1]) {
    for (let t = 0; t < 1; t += DT) {
      press(car, DT, { ...controls, steer: way })
      expect(new Vector3(0, 1, 0).applyQuaternion(car.rotation).y).toBeGreaterThan(Math.cos((10 * Math.PI) / 180))
    }
  }
})

it('falls back on its wheels when it lands across the way it goes', () => {
  const car = carOn(openField(), coupe)
  const tilted = jolt.Quat.prototype.sRotation(new jolt.Vec3(0, 0, 1), 0.6)
  worlds.at(-1)!.bodies.SetPositionRotationAndVelocity(car['chassis'].body.GetID(), new jolt.RVec3(-100, 2, -200), tilted, new jolt.Vec3(40, 0, -10), new jolt.Vec3(0, 0, 0))
  press(car, 4, {})
  expect(car.isStanding).toBe(true)
  expect(new Vector3(0, 1, 0).applyQuaternion(car.rotation).y).toBeGreaterThan(0.95)
})

it('still steers under full braking', () => {
  const car = carOn(openField(), coupe)
  while (car.speed < 90 / 3.6) press(car, DT, { throttle: 0.7 })
  const { heading } = car
  press(car, 1, { brake: 1, steer: 1 })
  expect(car.heading - heading).toBeGreaterThan(0.2)
})

it.each([[40, 20], [110, 40], [110, 80]])('climbs a kerb at %d km/h and %d degrees', (kmh, degrees) => {
  const width = 12
  const sidewalks: RoadData['sidewalks'] = [{ from: 0, side: 1, widths: new Array<number>(3000).fill(width) }]
  const car = carOn({ ...straightRoad(), rails: [], sidewalks }, coupe)
  const { chassis } = car as unknown as { chassis: { body: InstanceType<typeof jolt.Body> } }
  const [angle, speed] = [(degrees * Math.PI) / 180, kmh / 3.6]
  const turn = jolt.Quat.prototype.sRotation(new jolt.Vec3(0, 1, 0), -angle)
  const velocity = new jolt.Vec3(Math.sin(angle) * speed, 0, -Math.cos(angle) * speed)
  worlds.at(-1)!.bodies.SetPositionRotationAndVelocity(chassis.body.GetID(), new jolt.RVec3(-1, 0.02, -100), turn, velocity, new jolt.Vec3(0, 0, 0))
  for (let t = 0; t < 4 && car.x < 4 + width / 2; t += DT) press(car, DT, { throttle: 0.3 })
  console.info(`kerb at ${kmh} km/h, ${degrees}°: ${(car.speed * 3.6).toFixed(0)} km/h after`)
  expect(car.x).toBeGreaterThan(4 + width / 2)
  expect(car.speed).toBeGreaterThan(speed * 0.8)
})

describe('against a rail', () => {
  /** Seconds to be half a metre away from it, steering away, and the speed then. */
  const leaveRail = (car: Car) => {
    press(car, 0.3, { throttle: 1, steer: 1 })
    const from = car.road.lateral
    let time = 0
    for (; time < 4 && Math.abs(car.road.lateral - from) < 0.5; time += DT) press(car, DT, { throttle: 1, steer: -1 })
    return { time, speed: car.speed }
  }
  const launch = (kmh: number, degrees: number, grip: number) => {
    const car = Object.assign(carOn(straightRoad(), coupe), { weather: { grip, puddles: 0, ice: 0, gust: new Vector3() } })
    press(car, 0.3, {})
    const angle = (degrees * Math.PI) / 180
    const [turn, speed] = [jolt.Quat.prototype.sRotation(new jolt.Vec3(0, 1, 0), angle), kmh / 3.6]
    worlds.at(-1)!.bodies.SetPositionRotationAndVelocity(car['chassis'].body.GetID(), new jolt.RVec3(-1.5, 0.02, -100), turn, new jolt.Vec3(-Math.sin(angle) * speed, 0, -Math.cos(angle) * speed), new jolt.Vec3(0, 0, 0))
    press(car, 1, { throttle: 0.7, steer: 1 })
    return car
  }
  it.each([[30, 10], [60, 10], [100, 10], [150, 5], [50, 30], [15, 45], [10, 80]])('leaves at once when steered away: %d km/h, %d degrees', (kmh, degrees) => {
    for (const grip of [1, 0.5]) {
      const car = launch(kmh, degrees, grip)
      const before = car.speed
      const { time, speed } = leaveRail(car)
      console.info(`${kmh} km/h ${degrees} deg grip ${grip}: ${(before * 3.6).toFixed(0)} km/h along the rail, away in ${time.toFixed(2)} s at ${(speed * 3.6).toFixed(0)} km/h`)
      expect(time).toBeLessThan(0.95)
      expect(speed).toBeGreaterThan(0.8 * before)
    }
  })
})

it('tells when it rubs along a rail, and only then', () => {
  expect(drive(coupe, 3).takeContact()).toMatchObject({ impact: 0, scrape: 0, floor: 0, jolt: 0, clank: 0, crack: 0, plastic: 0, at: null })
  const car = drive(coupe, 3)
  press(car, 1.5, { throttle: 1, steer: 1 })
  expect(car.takeContact().scrape).toBeGreaterThan(8)
  const { speed } = car
  press(car, 1.5, { throttle: 1, steer: 1 })
  expect(car.speed).toBeLessThan(speed + 1) // no gain in leaning on it
  car.takeContact()
  expect(car.takeContact().scrape).toBe(0)
})

type Patches = { findPatches(): [number, number] }

describe('in the rain', () => {
  const { drizzle, rain, downpour, snow, ice } = weatherSettings.kinds
  const onIce = ice.grip * (1 - coupe.handling.blackIce)
  const grips = [1, drizzle.grip, rain.grip, downpour.grip, snow.grip, onIce]
  const wetCar = (grip: number) => Object.assign(carOn(openField(), coupe), { weather: { grip, puddles: 0, ice: 0, gust: new Vector3() } })
  const inOrder = (values: number[]) => values.every((value, i) => i === 0 || value > values[i - 1]!)

  it('brakes longer, starts slower and turns wider as the grip goes', () => {
    const [stops, starts, bends] = [[], [], []] as number[][] as [number[], number[], number[]]
    for (const grip of grips) {
      const car = wetCar(grip)
      let time = 0
      for (; car.speed < 100 / 3.6; time += DT) press(car, DT, { throttle: 1 })
      starts.push(time)
      const from = car.position.clone()
      while (car.forwardSpeed > 0.5) press(car, DT, { brake: 1 })
      stops.push(car.position.distanceTo(from))

      const turning = wetCar(grip)
      while (turning.speed < 100 / 3.6) press(turning, DT, { throttle: 1 })
      press(turning, 0.5, { throttle: 0.5, steer: 1 })
      const { heading, speed } = turning
      press(turning, 0.5, { throttle: 0.5, steer: 1 })
      bends.push((speed * 0.5) / (turning.heading - heading))
      for (const world of worlds.splice(0)) world.dispose() // the engine has no room for them all
    }
    const round = (values: number[]) => values.map((value) => value.toFixed(1)).join(' / ')
    console.info(`dry, drizzle, rain, downpour, snow, black ice. 100-0 km/h: ${round(stops)} m, 0-100 km/h: ${round(starts)} s, bend at 100 km/h: ${round(bends)} m`)
    expect([stops, bends].map(inOrder)).toEqual([true, true])
    expect(starts.at(-1)).toBeGreaterThan(starts[0]!)
    expect(stops[3]! / stops[0]!).toBeLessThan(1.8)
    expect(stops.at(-1)! / stops[0]!).toBeLessThan(4)
  })

  it.each(grips.slice(1))('widens its bend, and never drifts by itself: grip %d', (grip) => {
    for (const kmh of [60, 110, 170]) {
      const car = wetCar(grip)
      press(car, 0.3, {})
      worlds.at(-1)!.bodies.SetLinearVelocity(car['chassis'].body.GetID(), new jolt.Vec3(0, 0, -kmh / 3.6))
      for (const controls of [{ steer: 1, throttle: 1 }, { steer: -1, throttle: 1 }, { steer: 1 }, { throttle: 1 }]) {
        for (let t = 0; t < 1; t += DT) {
          press(car, DT, controls)
          expect(car.drifting).toBe(false)
          expect(slide(car)).toBeLessThan(8)
        }
      }
    }
  })

  it('floats in a puddle at speed: wider, slower, without a spin, and holds again after it', () => {
    const { from, full, loss } = coupe.handling.aquaplaning
    /** `moved`: metres to the side in a second. The nose can turn in more than the car does. */
    const bendAt = (kmh: number, isFlooded: boolean) => {
      const car = wetCar(downpour.grip)
      vi.spyOn(car as unknown as Patches, 'findPatches').mockReturnValue([isFlooded ? 1 : 0, 0])
      press(car, 0.3, {})
      worlds.at(-1)!.bodies.SetLinearVelocity(car['chassis'].body.GetID(), new jolt.Vec3(0, 0, -kmh / 3.6))
      press(car, 0.6, { throttle: 1 })
      const { x } = car
      for (let t = 0; t < 1; t += DT) {
        press(car, DT, { throttle: 1, steer: 1 })
        expect(slide(car)).toBeLessThan(8)
        expect(car.drifting).toBe(false)
      }
      return { moved: x - car.x, speed: car.speed }
    }
    expect(bendAt(from * 3.6 - 25, true).moved).toBeCloseTo(bendAt(from * 3.6 - 25, false).moved, 1)
    const [dry, flooded] = [bendAt(full * 3.6 + 10, false), bendAt(full * 3.6 + 10, true)]
    expect(flooded.moved).toBeLessThan(dry.moved * (1 - loss / 2))
    expect(flooded.moved).toBeGreaterThan(dry.moved * 0.4)
    expect(flooded.speed).toBeLessThan(dry.speed)
  })

  it('slips a little on dead leaves, more on wet ones, and never drifts by itself', () => {
    const [none, dry, wet] = [[0, 0], [1, 0], [1, 1]].map(([leaves, damp]) => {
      const car = wetCar(1)
      car.weather = { ...car.weather, wet: damp! }
      vi.spyOn(car as unknown as { findLeaves(): number }, 'findLeaves').mockReturnValue(leaves!)
      while (car.speed < 100 / 3.6) press(car, DT, { throttle: 1 })
      const turnFor = (seconds: number) => {
        const { heading, speed } = car
        for (let t = 0; t < seconds; t += DT) {
          press(car, DT, { throttle: 0.5, steer: 1 })
          expect(car.drifting).toBe(false)
          expect(slide(car)).toBeLessThan(8)
        }
        return (speed * seconds) / Math.abs(car.heading - heading)
      }
      turnFor(0.5)
      return turnFor(0.5) // radius of the bend, in metres
    }) as [number, number, number]
    console.info(`bend at 100 km/h without leaves, on dry ones, on wet ones: ${[none, dry, wet].map((radius) => radius.toFixed(1)).join(' / ')} m`)
    expect(dry).toBeGreaterThan(none)
    expect(wet).toBeGreaterThan(dry)
    expect(wet / none).toBeLessThan(1.25)
  })

  it('is pushed by the wind of a storm, without leaving its lane at once', () => {
    const car = wetCar(1)
    car.weather = { grip: weatherSettings.kinds.storm.grip, puddles: 0, ice: 0, gust: new Vector3(weatherSettings.kinds.storm.gusts, 0, 0) }
    while (car.speed < 90 / 3.6) press(car, DT, { throttle: 1 })
    const { x } = car
    press(car, 2, { throttle: 0.4 })
    expect(car.x - x).toBeGreaterThan(0.3)
    expect(car.x - x).toBeLessThan(4) // two seconds at the peak of a gust, without a touch of the wheel
  })

  it('crosses a patch of black ice in a bend without a spin, and holds again after it', () => {
    const car = wetCar(ice.grip)
    const patches = vi.spyOn(car as unknown as Patches, 'findPatches').mockReturnValue([0, 0])
    const turnedIn = (seconds: number, steer: number) => {
      const { heading } = car
      for (let t = 0; t < seconds; t += DT) {
        press(car, DT, { throttle: 0.5, steer })
        expect(slide(car)).toBeLessThan(8)
        expect(car.drifting).toBe(false)
      }
      return car.heading - heading
    }
    while (car.speed < 80 / 3.6) press(car, DT, { throttle: 1 })
    turnedIn(0.5, 1)
    const before = turnedIn(0.5, 1)
    patches.mockReturnValue([0, 1])
    turnedIn(0.3, 1)
    expect(turnedIn(0.5, 1)).toBeLessThan(0.7 * before)
    patches.mockReturnValue([0, 0])
    turnedIn(0.5, 1)
    expect(turnedIn(0.5, 1)).toBeGreaterThan(0.85 * before)
  })
})

it.each([1, 5, 8])('crosses every state of road on its wheels, in its lane, and feels the broken ones (%i)', (seed) => {
  const car = carOn({ ...straightRoad(), carriageways: new Array<number>(3000).fill(4) }, coupe)
  const { track } = car.road
  layStates(track, seed)
  const jolts = { smooth: 0, rough: 0 }
  let [lowest, least] = [1, 1]
  for (let t = 0; t < 70 && car.road.distance < 2900; t += DT) {
    // Holds its lane with the tip of the fingers: let alone, the car leaves it slowly even on an ordinary road.
    const steer = 0.05 * car.road.lateral - car.heading
    expect(Math.abs(steer)).toBeLessThan(0.05)
    car.step(DT, { throttle: car.speed < 25 ? 1 : 0, brake: 0, steer, handbrake: false })
    const bumps = roadStateAt(track, car.road.index, 'bumps')
    const { jolt } = car.takeContact()
    if (bumps < 0.02) jolts.smooth = Math.max(jolts.smooth, jolt)
    else if (bumps > 0.7) jolts.rough = Math.max(jolts.rough, jolt)
    lowest = Math.min(lowest, new Vector3(0, 1, 0).applyQuaternion(car.rotation).y)
    least = Math.min(least, roadStateAt(track, car.road.index, 'grip'))
    expect(Math.abs(car.road.lateral)).toBeLessThan(0.3)
    expect(car.drifting).toBe(false)
  }
  expect(car.road.distance).toBeGreaterThan(1500)
  expect(least).toBeLessThan(0.85)
  expect(lowest).toBeGreaterThan(0.99)
  expect(jolts.rough).toBeGreaterThan(0.5)
  expect(jolts.smooth).toBeLessThan(0.3)
})

it('brakes longer once its brakes are hot, unless the setting says no', () => {
  const stop = (impact: number, heat: number) => {
    const car = drive(coupe, 8)
    car.strain.impact = impact
    car.strain.brakeHeat.front = heat
    const from = car.road.distance
    for (let i = 0; i < 1200 && car.speed > 1; i++) press(car, DT, { brake: 1 })
    return car.road.distance - from
  }
  const [fresh, hot, ignored] = [stop(1, 0), stop(1, 1), stop(0, 1)]
  expect(hot).toBeGreaterThan(fresh * 1.02)
  expect(hot).toBeLessThan(fresh * 1.25) // light
  expect(Math.abs(ignored - fresh)).toBeLessThan(fresh * 0.05)
})

/** A straight road, then a bend to the left that tightens gently, with a gutter on its inside or without. */
function bendWithGutter(drain: 'gutter' | null): RoadData {
  const [length, start, end, radius, ease] = [420, 220, 280, 32, 18]
  const points: RoadData['points'] = []
  for (let i = 0, x = 0, z = 0, heading = 0; i < length; i++) {
    points.push([x, 0, z])
    if (i >= start && i < end) heading += Math.min(1, (i - start) / ease, (end - i) / ease) / radius
    x -= Math.sin(heading)
    z -= Math.cos(heading)
  }
  const roadsides = ([-1, 1] as const).map((side) => ({ from: 0, to: length - 1, side, soil: 'grass' as const, drain: side < 0 ? drain : null, wall: 'concrete' as const, isTown: false }))
  return { ...straightRoad(0, length), points, halfWidths: new Array<number>(length).fill(3.5), rails: [], roadsides, verges: { left: new Array<number[]>(length).fill([0, 0, 0, 0, 0, 0]), right: new Array<number[]>(length).fill([0, 0, 0, 0, 0, 0]) } }
}

it('is held by the gutter on the inside of a bend, until it is too fast or steers out', () => {
  const run = (drain: 'gutter' | null, speed: number, leaves = false) => {
    const car = carOn(bendWithGutter(drain), coupe)
    const aim = coupe.dimensions.trackWidth / 2 - 3.7 // the left wheels in it
    let [held, steps, last] = [0, 0, 0]
    while (car.road.index < 275 && steps < 5000) {
      const { index, lateral, dirX, dirZ } = car.road
      const off = Math.atan2(-dirX, -dirZ) - car.heading
      const isBending = index > 222
      const steer = isBending ? (leaves && index > 245 ? -0.3 : 1) : MathUtils.clamp((lateral - aim) / 4 + 2.5 * Math.atan2(Math.sin(off), Math.cos(off)), -1, 1)
      car.step(DT, { throttle: car.speed < speed ? 0.9 : 0, brake: 0, steer, handbrake: false })
      steps++
      if (isBending) [held, last] = [held + car.gutter, last + 1]
    }
    return { share: held / last, gutter: car.gutter }
  }
  expect(run(null, 18).share).toBe(0)
  expect(run('gutter', 18).share).toBeGreaterThan(0.75)
  expect(run('gutter', 25).share).toBeLessThan(0.4)
  expect(run('gutter', 16, true).gutter).toBeLessThan(0.1)
})

it('turns tighter on rough red asphalt, above all in the rain', () => {
  const turn = (isRed: boolean, weather: { grip: number; wet: number }) => {
    const marks = isRed ? Array.from({ length: 900 }, (_, k) => ({ at: 20 + 3 * k, facing: 1 as const, lane: 0, kind: 'grip' as const, reason: 'deduced' as const })) : []
    const car = carOn({ ...openField(), lanes: new Array<number>(3000).fill(1), carriageways: new Array<number>(3000).fill(900), marks }, coupe)
    car.weather = { puddles: 0, ice: 0, gust: new Vector3(), ...weather }
    press(car, 4, { throttle: 1 })
    const from = car.heading
    press(car, 1, { steer: 1 })
    return car.heading - from
  }
  const [dry, rain] = [{ grip: 1, wet: 0 }, { grip: 0.75, wet: 1 }]
  const gain = (weather: typeof dry) => turn(true, weather) / turn(false, weather) - 1
  expect(gain(dry)).toBeGreaterThan(0.01)
  expect(gain(dry)).toBeLessThan(0.08)
  expect(gain(rain)).toBeGreaterThan(2 * gain(dry))
})

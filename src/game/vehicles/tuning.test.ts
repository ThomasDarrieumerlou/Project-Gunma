import { MathUtils, Vector3 } from 'three'
import { afterEach, describe, expect, it, test } from 'vitest'
import { readSetups } from '../../savedSetups'
import { Car, type Controls } from '../car'
import { RoadNetwork } from '../network'
import { loadJolt } from '../physics/jolt'
import { World } from '../physics/World'
import { createRoad } from '../scenery/road'
import { Terrain } from '../scenery/terrain'
import type { RoadData } from '../track'
import { coupe } from './coupe'
import { performanceOf } from './performance'
import { isModified, isSame, presets, stockSetup, tyreKinds } from './setup'
import { partIds, readTuning, stockTuning, tune, tunedParts } from './tuning'

const DT = 1 / 120
const LENGTH = 3000
const jolt = await loadJolt()
const worlds: World[] = []
afterEach(() => worlds.splice(0).forEach((world) => world.dispose())) // the memory of the engine is fixed

function field(spec = coupe): Car {
  const fill = <T>(value: T) => new Array<T>(LENGTH).fill(value)
  const road: RoadData = {
    names: [{ from: 0, name: 'Test' }], points: Array.from({ length: LENGTH }, (_, i) => [0, 0, -i]), halfWidths: fill(150), banks: fill(0),
    lanes: fill(2), lanesAhead: fill(1), laneWidths: fill(3), carriageways: fill(6), bays: [], sidewalks: [], gutters: [], roadsides: [], delineators: [],
    signs: [], lamps: [], crossings: [], stopLines: [], marks: [], noOvertaking: [], verges: { left: fill([]), right: fill([]) }, rails: [], walls: [],
    tunnels: [], bridges: [], mouths: [], openLines: [], under: [], links: [],
  }
  const network = new RoadNetwork([road])
  const terrain = new Terrain({ originX: -100, originZ: -LENGTH, cell: 100, cols: 3, rows: 32, minY: -500, scaleY: 1, holes: [] }, new Uint16Array(96))
  const world = new World(jolt, { terrain, tracks: network.tracks, objects: [createRoad(network.main, terrain)] })
  worlds.push(world)
  const car = new Car(world, network, coupe)
  if (spec !== coupe) car.adjust(spec)
  car.placeAt(network.main, 20)
  return car
}
const press = (car: Car, seconds: number, controls: Partial<Controls>) => {
  for (let t = 0; t < seconds; t += DT) car.step(DT, { throttle: 0, brake: 0, steer: 0, handbrake: false, ...controls })
}
const upright = (car: Car) => new Vector3(0, 1, 0).applyQuaternion(car.rotation).y

/** Each choice alone, then the ready-made ones. */
const setups = [
  ...partIds.flatMap((id) => Object.entries(tunedParts[id].choices).filter(([choice]) => choice !== 'stock').map(([choice, { name }]) => ({ name: `${tunedParts[id].name}, ${name}`, tyres: 'road' as const, tuning: { ...stockTuning(), [id]: choice } }))),
  ...presets,
  { name: 'Haute, souple et penchée', tyres: 'sport' as const, tuning: { engine: 'stage2', gearbox: 'short', height: 'high', springs: 'soft', brakes: 'rear', camber: 'strong' } },
]

test('the car as it came stays exactly the same', () => {
  expect(tune(coupe, stockTuning())).toEqual(coupe)
  expect(isModified(stockSetup)).toBe(false)
  expect(isSame(presets[0]!, stockSetup)).toBe(true)
  for (const { stock } of partIds.map((id) => tunedParts[id].choices)) expect(stock?.effects).toEqual({})
})

test('every ready-made setting names real choices, and counts as a modified car', () => {
  for (const { tuning } of presets) expect(readTuning(tuning)).toEqual(tuning)
  for (const preset of presets.slice(1)) expect(isModified(preset)).toBe(true)
  expect(isModified({ tyres: 'road', tuning: { ...stockTuning(), camber: 'sport' } })).toBe(true)
})

test('keeps the saved settings that make sense', () => {
  const mine = { name: 'Réglage 1', tyres: 'snow', tuning: { ...stockTuning(), height: 'high' } }
  expect(readSetups(JSON.parse(JSON.stringify([mine, null, 3, { tyres: 'snow' }])))).toEqual([mine])
  expect(readSetups({ name: 'x' })).toEqual([])
})

describe.each(setups)('$name', ({ tyres, tuning }) => {
  it('takes a bend at full speed on its wheels, and never drifts by itself', () => {
    const car = field(tune(coupe, tuning))
    car.tyres = tyreKinds[tyres]
    press(car, 9, { throttle: 1 })
    for (const steer of [1, -1, 1]) {
      for (let k = 0; k < 15; k++) {
        press(car, 0.1, { throttle: 0.6, steer })
        expect(upright(car)).toBeGreaterThan(0.94)
        expect(car.drifting).toBe(false)
      }
    }
  })
})

test('the gauges say what the car does', () => {
  for (const { tyres, tuning } of [presets[0]!, presets[1]!, presets[4]!]) {
    const spec = tune(coupe, tuning)
    const says = performanceOf(spec, tyreKinds[tyres], 0.8)
    const car = field(spec)
    car.tyres = tyreKinds[tyres]
    press(car, 1, {})
    let sprint = 0
    for (; car.speed < 100 / 3.6 && sprint < 20; sprint += DT) press(car, DT / 2, { throttle: 1 })
    const from = car.z
    press(car, DT / 2, {})
    let time = 0
    for (; car.speed > 0.5 && time < 10; time += DT) press(car, DT / 2, { brake: 1 })
    expect(MathUtils.clamp(says.sprint / sprint, 0.88, 1.12)).toBe(says.sprint / sprint)
    expect(MathUtils.clamp(says.braking / (from - car.z), 0.88, 1.12)).toBe(says.braking / (from - car.z))
  }
})

test('the wheels come to the edge of locking sooner in the rain, and in a bend', () => {
  const loadAt = (grip: number, controls: Partial<Controls>) => {
    const car = field()
    car.weather = { ...car.weather, grip }
    press(car, 4, { throttle: 1 })
    press(car, 0.4, controls)
    return car.readBraking()
  }
  const dry = loadAt(1, { brake: 0.7 })
  expect(dry.pressure).toBe(0.7)
  expect(dry.load).toBeCloseTo(0.7, 1)
  expect(loadAt(1, { brake: 1 }).load).toBeGreaterThanOrEqual(1)
  expect(loadAt(0.65, { brake: 0.7 }).load).toBeGreaterThan(1)
  expect(loadAt(1, { brake: 0.7, steer: 1 }).load).toBeGreaterThan(dry.load + 0.05)
  expect(loadAt(1, { throttle: 1 })).toEqual({ pressure: 0, load: 0 })
})

test('each setting is felt', () => {
  const says = (id: string, choice: string) => performanceOf(tune(coupe, { ...stockTuning(), [id]: choice }), tyreKinds.road, 0.8)
  const stock = says('engine', 'stock')
  expect(says('engine', 'stage2').sprint).toBeLessThan(stock.sprint)
  expect(says('gearbox', 'short').sprint).toBeLessThan(stock.sprint)
  expect(says('gearbox', 'long').topSpeed).toBeGreaterThan(says('gearbox', 'short').topSpeed)
  const heightOf = (height: string) => {
    const car = field(tune(coupe, { ...stockTuning(), height }))
    press(car, 2, {})
    return car.position.y
  }
  expect(heightOf('low') - heightOf('stock')).toBeCloseTo(-0.03, 2)
  expect(heightOf('high') - heightOf('stock')).toBeCloseTo(0.03, 2)
  // Braking into a bend at 65 km/h: only the brakes set to the rear let go.
  const drifts = (brakes: string, kmh: number) => {
    const car = field(tune(coupe, { ...stockTuning(), brakes }))
    while (car.speed < kmh / 3.6) press(car, DT / 2, { throttle: 1 })
    press(car, 0.05, { brake: 1, steer: 1 })
    return car.drifting
  }
  expect([drifts('rear', 52), drifts('stock', 52), drifts('stock', 72), drifts('front', 72)]).toEqual([true, false, true, false])
})

test('changing settings over and over keeps the car in place, and the memory of the engine', () => {
  const car = field()
  press(car, 1, {})
  car.strain.brakeWear = 0.4
  const [spot, { sGetFreeMemory }] = [car.position.clone(), jolt.JoltInterface.prototype]
  car.adjust(tune(coupe, { ...stockTuning(), height: 'low' }))
  const free = sGetFreeMemory()
  for (let k = 0; k < 60; k++) {
    car.adjust(tune(coupe, { ...stockTuning(), height: k % 2 ? 'low' : 'high' }))
    press(car, 0.1, { handbrake: true })
  }
  expect((free - sGetFreeMemory()) / 60).toBeLessThan(20_000)
  car.adjust(coupe)
  press(car, 1, {})
  expect(car.position.distanceTo(spot)).toBeLessThan(0.05)
  expect(car.strain.brakeWear).toBe(0.4)
})

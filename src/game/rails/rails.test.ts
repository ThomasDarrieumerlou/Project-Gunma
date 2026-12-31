import { afterEach, expect, it } from 'vitest'
import { Car, type Controls } from '../car'
import { RoadNetwork } from '../network'
import { loadJolt } from '../physics/jolt'
import { World } from '../physics/World'
import { createRoad } from '../scenery/road'
import { Terrain } from '../scenery/terrain'
import type { RailKind, RoadData } from '../track'
import { coupe } from '../vehicles/coupe'

const DT = 1 / 120
const WIDE = 60 // half width of the road: room to reach the rail at any angle
const jolt = await loadJolt()
const worlds: World[] = []
afterEach(() => worlds.splice(0).forEach((world) => world.dispose()))

function straightRoad(kind: RailKind = 'beam', length = 600): RoadData {
  const fill = <T>(value: T) => new Array<T>(length).fill(value)
  return {
    names: [{ from: 0, name: 'Test' }],
    points: Array.from({ length }, (_, i) => [0, 0, -i]),
    halfWidths: fill(WIDE),
    banks: fill(0),
    lanes: fill(2),
    lanesAhead: fill(1),
    laneWidths: fill(3), carriageways: fill(6),
    bays: [], sidewalks: [], gutters: [], roadsides: [], delineators: [], signs: [], lamps: [], crossings: [], stopLines: [], marks: [], noOvertaking: [],
    verges: { left: fill([]), right: fill([]) },
    rails: [{ from: 0, to: length - 1, side: 1, inner: false, reason: 'mapped', kind }],
    walls: [], tunnels: [], bridges: [], mouths: [], openLines: [], under: [], links: [],
  }
}

/** Throws the car at the right rail, `degrees` from the road, then lets it go for a while. */
function crash(kmh: number, degrees: number, seconds = 1.5, road = straightRoad()) {
  const network = new RoadNetwork([road])
  const terrain = new Terrain({ originX: -200, originZ: -1000, cell: 100, cols: 6, rows: 12, minY: -8, scaleY: 1, holes: [] }, new Uint16Array(72))
  const world = new World(jolt, { terrain, tracks: network.tracks, objects: [createRoad(network.main, terrain)] })
  worlds.push(world)
  const car = new Car(world, network, coupe)
  const angle = (degrees * Math.PI) / 180
  const launch = (x: number, distance: number, speed: number) => {
    car.placeAt(network.main, distance)
    const body = (car as unknown as { chassis: { body: InstanceType<typeof jolt.Body> } }).chassis.body
    const turn = jolt.Quat.prototype.sRotation(new jolt.Vec3(0, 1, 0), -angle)
    const velocity = new jolt.Vec3(Math.sin(angle) * speed, 0, -Math.cos(angle) * speed)
    world.bodies.SetPositionRotationAndVelocity(body.GetID(), new jolt.RVec3(x, 0.02, -distance), turn, velocity, new jolt.Vec3(0, 0, 0))
  }
  const run = (time: number, controls: Partial<Controls> = {}) => {
    let outermost = 0
    let highest = 0
    for (let t = 0; t < time; t += DT) {
      car.step(DT, { throttle: 0, brake: 0, steer: 0, handbrake: false, ...controls })
      outermost = Math.max(outermost, car.x)
      highest = Math.max(highest, car.position.y)
    }
    return { outermost, highest }
  }
  launch(WIDE - 6, 200, kmh / 3.6)
  const { outermost, highest } = run(seconds)
  world.rails.update()
  const bent = () => {
    world.rails.fixed.updateMatrixWorld(true)
    let far = 0
    for (const { line } of (world.rails as unknown as { sections: { line: { pushed: Float32Array } }[] }).sections) far = Math.max(far, ...line.pushed)
    return far
  }
  return { car, world, outermost, highest, bent, launch, run }
}

type Crash = ReturnType<typeof crash>

it('holds a light touch without a mark', () => {
  const { bent, outermost, world } = crash(60, 7)
  expect(bent()).toBe(0)
  expect(world.rails.debris.count).toBe(0)
  expect(outermost).toBeLessThan(WIDE)
})

it('bends under a harder one, keeps the car on the road, and stays bent', () => {
  const { bent, outermost, world, car } = crash(80, 17)
  console.info(`80 km/h, 17°: pushed ${bent().toFixed(2)} m, car then at ${(car.speed * 3.6).toFixed(0)} km/h`)
  expect(bent()).toBeGreaterThan(0.15)
  expect(bent()).toBeLessThan(0.8)
  expect(world.rails.debris.count).toBe(0)
  expect(outermost).toBeLessThan(WIDE + 0.8)
  expect(car.speed * 3.6).toBeGreaterThan(40)
})

it.each([[110, 35], [110, 40], [60, 90], [160, 45]])('breaks at %d km/h and %d degrees: the car goes through, slower', (kmh, degrees) => {
  const { outermost, highest, world, car } = crash(kmh, degrees)
  console.info(`${kmh} km/h, ${degrees}°: ${world.rails.debris.count} beams, ${(car.speed * 3.6).toFixed(0)} km/h after 1.5 s, ${(outermost - WIDE).toFixed(1)} m out, highest ${highest.toFixed(2)}`)
  expect(world.rails.debris.count).toBeGreaterThan(0)
  expect(world.rails.debris.count).toBeLessThan(8)
  expect(outermost).toBeGreaterThan(WIDE + 3)
  expect(highest).toBeLessThan(0.4) // through it, not over it
  expect(car.speed).toBeLessThan((kmh / 3.6) * 1.05 + 8)
})

it('gives way sooner where it was already hit, and is new again once repaired', () => {
  const { launch, run, world, bent } = crash(35, 80)
  const first = bent()
  expect(first).toBeGreaterThan(0.3)
  expect(world.rails.debris.count).toBe(0)
  launch(WIDE - 6, 200, 35 / 3.6)
  run(1.5)
  expect(world.rails.debris.count).toBeGreaterThan(0)

  world.rails.repair()
  world.rails.update()
  expect([bent(), world.rails.debris.count, world.rails.debris.mesh.count]).toEqual([0, 0, 0])
  launch(WIDE - 6, 200, 35 / 3.6)
  run(1.5)
  expect(bent()).toBeCloseTo(first, 1)
  expect(world.rails.debris.count).toBe(0)
})

it('keeps a limited number of broken beams', () => {
  const { launch, run, world } = crash(110, 60, 0.6)
  for (let k = 1; k < 26; k++) {
    launch(WIDE - 6, 60 + k * 18, 110 / 3.6)
    run(0.5)
  }
  expect(world.rails.debris.count).toBe(20)
})

it('takes a hit according to its kind', () => {
  const hit = (kind: RailKind) => crash(80, 25, 1.5, straightRoad(kind))
  const [beam, cable, parapet, concrete] = (['beam', 'cable', 'parapet', 'concrete'] as const).map((kind) => hit(kind)) as [Crash, Crash, Crash, Crash]
  console.info(`80 km/h, 25°: ${[beam, cable, parapet, concrete].map(({ bent }) => bent().toFixed(2)).join(', ')} m`)
  expect(cable.bent()).toBeGreaterThan(1.3 * beam.bent()) // soft
  expect(parapet.bent()).toBeLessThan(0.7 * beam.bent())
  expect(concrete.bent()).toBe(0)
  for (const { outermost } of [cable, parapet, concrete]) expect(outermost).toBeLessThan(WIDE + 2.2) // nobody goes through
})

it('never lets a car through concrete', () => {
  const { outermost, world } = crash(160, 60, 1.5, straightRoad('concrete'))
  expect(outermost).toBeLessThan(WIDE)
  expect(world.rails.debris.count).toBe(0)
})

it('bends from a kind into the next one, but not into concrete', () => {
  const LAST = 215 // just after the hit
  const next = (kind: RailKind) => {
    const road = straightRoad()
    const [rail] = road.rails
    road.rails = [{ ...rail!, to: LAST }, { ...rail!, from: LAST + 1, kind }]
    const { world, bent, outermost } = crash(80, 22, 1.5, road)
    const [{ line }] = (world.rails as unknown as { sections: [{ line: { pushed: Float32Array } }] }).sections
    return { bent: bent(), outermost, beyond: Math.max(...line.pushed.slice(LAST + 1)) }
  }
  const [cable, concrete] = [next('cable'), next('concrete')]
  console.info('across kinds', JSON.stringify([cable, concrete]))
  expect(cable.beyond).toBeGreaterThan(0.1)
  expect(concrete.beyond).toBe(0)
  expect(concrete.bent).toBeGreaterThan(0.1)
  for (const { outermost } of [cable, concrete]) expect(outermost).toBeLessThan(WIDE + 1)
})

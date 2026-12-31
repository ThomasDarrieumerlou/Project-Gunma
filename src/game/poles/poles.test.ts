import { BoxGeometry, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Vector3 } from 'three'
import { afterEach, expect, it } from 'vitest'
import { Car } from '../car'
import { RoadNetwork } from '../network'
import { loadJolt } from '../physics/jolt'
import { World } from '../physics/World'
import { StreetLights } from '../scenery/lamps'
import { createRoad } from '../scenery/road'
import { Terrain } from '../scenery/terrain'
import type { Guide, RoadData } from '../track'
import { coupe } from '../vehicles/coupe'
import type { PoleKind } from './settings'

const DT = 1 / 120
const HEAD = new Vector3(1.8, 6.85, 0) // the lantern, from the foot of the lamp
const jolt = await loadJolt()
const worlds: World[] = []
afterEach(() => worlds.splice(0).forEach((world) => world.dispose()))

/** A road with one sign and, further, one lamp, both on a wide sidewalk on its right. */
function setUp() {
  const count = 500
  const fill = <T>(value: T) => new Array<T>(count).fill(value)
  const road: RoadData = {
    names: [{ from: 0, name: 'Test' }],
    points: Array.from({ length: count }, (_, i) => [0, 0, -i]),
    halfWidths: fill(20), banks: fill(0), lanes: fill(2), lanesAhead: fill(1), laneWidths: fill(3), carriageways: fill(6),
    bays: [], sidewalks: [], gutters: [], roadsides: [], delineators: [{ at: 400, side: 1 }], crossings: [], stopLines: [], marks: [], noOvertaking: [],
    signs: [{ at: 100, side: 1, facing: 1, kind: 'stop', reason: 'official' }],
    lamps: [{ at: 250, side: 1, reason: 'town' }],
    verges: { left: fill([]), right: fill([]) },
    rails: [], walls: [], tunnels: [], bridges: [], mouths: [], openLines: [], under: [], links: [],
  }
  const network = new RoadNetwork([road])
  const terrain = new Terrain({ originX: -200, originZ: -1000, cell: 100, cols: 6, rows: 12, minY: 0, scaleY: 1, holes: [] }, new Uint16Array(72))
  const guides: Guide[] = [{ road: 0, at: 325, side: 1, facing: 1, route: 33, places: [{ name: '伊香保', latin: 'Ikaho', km: 7 }] }]
  const world = new World(jolt, { terrain, tracks: network.tracks, guides, objects: [createRoad(network.main, terrain)] })
  worlds.push(world)
  const car = new Car(world, network, coupe)
  const at = { sign: 100, guide: 325, lamp: 250, delineator: 400 }
  /** Drives along the edge of the road into a pole. */
  const crash = (kind: Exclude<PoleKind, 'mirror'>, kmh: number, seconds = 0.6) => {
    const [x] = network.main.standAt(at[kind], 1)
    car.placeAt(network.main, at[kind] - 3)
    const { chassis } = car as unknown as { chassis: { body: InstanceType<typeof jolt.Body> } }
    const velocity = new jolt.Vec3(0, 0, -kmh / 3.6)
    world.bodies.SetPositionRotationAndVelocity(chassis.body.GetID(), new jolt.RVec3(x - 0.3, 0.02, 3 - at[kind]), jolt.Quat.prototype.sIdentity(), velocity, new jolt.Vec3(0, 0, 0))
    let highest = 0
    for (let t = 0; t < seconds; t += DT) {
      car.step(DT, { throttle: 0, brake: 0, steer: 0, handbrake: false })
      world.poles.update(DT)
      highest = Math.max(highest, car.position.y)
    }
    const lean = (world.poles.leanOf(kind, 0) * 180) / Math.PI
    console.info(`${kind} at ${kmh} km/h: leans ${lean.toFixed(0)}°, car then at ${(car.speed * 3.6).toFixed(0)} km/h, highest ${highest.toFixed(2)}`)
    return { lean, highest }
  }
  return { world, car, crash, network }
}

it('flattens a sign, which hardly slows the car', () => {
  const { car, crash } = setUp()
  const { lean, highest } = crash('sign', 80)
  expect(lean).toBeGreaterThan(80)
  expect(lean).toBeLessThan(90)
  expect(car.speed * 3.6).toBeGreaterThan(60)
  expect(highest).toBeLessThan(0.3)
})

it('bends a sign half way at low speed', () => {
  const { lean } = setUp().crash('sign', 14)
  expect(lean).toBeGreaterThan(10)
  expect(lean).toBeLessThan(75)
})

it('bends the mast of a direction sign, whose board hangs over the lane', () => {
  const { crash, world, network } = setUp()
  const lean = crash('guide', 40).lean
  expect(lean).toBeGreaterThan(5)
  expect(lean).toBeLessThan(80)
  world.poles.repair()
  const board = world.poles.spotOf('guide', 0, new Vector3(2, 5, 0))
  expect(board.x).toBeCloseTo(network.main.standAt(325, 1)[0] + 2)
  expect(board.y).toBeGreaterThan(4.7)
})

it('bends a street lamp less than a sign, and stops the car sooner', () => {
  const { car, crash } = setUp()
  const { lean } = crash('lamp', 30)
  expect(lean).toBeGreaterThan(20)
  expect(lean).toBeLessThan(70)
  expect(car.speed * 3.6).toBeLessThan(15)
  const fast = setUp()
  expect(fast.crash('lamp', 90).lean).toBeGreaterThan(80)
  expect(fast.car.speed * 3.6).toBeGreaterThan(40)
})

it('puts a lamp out from a certain damage only, moves its light with it, and repairs it', () => {
  const { world, crash } = setUp()
  const { poles } = world
  const standing = poles.spotOf('lamp', 0, HEAD)
  expect(standing.y).toBeCloseTo(HEAD.y, 0)
  crash('lamp', 15)
  expect(poles.leanOf('lamp', 0)).toBeGreaterThan(0.05)
  expect(poles.isOut('lamp', 0)).toBe(false)
  expect(poles.spotOf('lamp', 0, HEAD).distanceTo(standing)).toBeGreaterThan(0.5)
  crash('lamp', 40) // the damage adds up
  expect(poles.isOut('lamp', 0)).toBe(true)
  expect(poles.isOut('sign', 0)).toBe(false)
  poles.repair()
  expect(poles.isOut('lamp', 0)).toBe(false)
  expect(poles.leanOf('lamp', 0)).toBe(0)
  expect(poles.spotOf('lamp', 0, HEAD).distanceTo(standing)).toBeLessThan(1e-6)
  expect(crash('lamp', 30).lean).toBeGreaterThan(20) // solid again
})

it('keeps the length of a pole as it bends, and draws it in one piece', () => {
  const { world, crash } = setUp()
  const { poles } = world
  const foot = poles.spotOf('sign', 0, new Vector3())
  const pole = new InstancedMesh(new BoxGeometry(0.07, 2.6, 0.07).translate(0, 1.3, 0), new MeshStandardMaterial(), 1)
  pole.setMatrixAt(0, new Matrix4().setPosition(foot))
  poles.dress('sign', [[{ mesh: pole, index: 0 }]])
  crash('sign', 80)
  const drawn = poles.root.children.filter((child) => child instanceof Mesh && child.visible) as Mesh[]
  expect(drawn).toHaveLength(1)
  const instance = new Matrix4()
  pole.getMatrixAt(0, instance)
  expect(instance.determinant()).toBe(0) // the standing one is hidden

  let length = 0
  for (let y = 0.05; y <= 2.6; y += 0.05) {
    length += poles.spotOf('sign', 0, new Vector3(0, y, 0)).distanceTo(poles.spotOf('sign', 0, new Vector3(0, y - 0.05, 0)))
  }
  expect(length).toBeCloseTo(2.6, 1)
  poles.repair()
  pole.getMatrixAt(0, instance)
  expect(instance.determinant()).toBeCloseTo(1)
})

it('is worth no light once out', () => {
  const canvas = { getContext: () => ({ createRadialGradient: () => ({ addColorStop: () => {} }), fillRect: () => {} }) }
  Object.assign(globalThis, { document: { createElement: () => canvas } })
  const { world, crash, network } = setUp()
  const lights = new StreetLights(network.tracks, world.poles, 4)
  const brightness = () => {
    lights.update(new Vector3(20, 0, -230), 0)
    let sum = 0
    lights.root.traverse((child) => 'intensity' in child && child.visible && (sum += child.intensity as number))
    return sum
  }
  expect(brightness()).toBeGreaterThan(100)
  crash('lamp', 60)
  expect(brightness()).toBe(0)
  world.poles.repair()
  expect(brightness()).toBeGreaterThan(100)
})

it('lays a delineator down, and hardly slows the car', () => {
  const { car, crash } = setUp()
  expect(crash('delineator', 60).lean).toBeGreaterThan(70)
  expect(car.speed * 3.6).toBeGreaterThan(50)
})

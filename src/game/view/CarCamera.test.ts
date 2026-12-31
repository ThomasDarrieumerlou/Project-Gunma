import { PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { expect, it } from 'vitest'
import { coupe } from '../vehicles/coupe'
import { cameraSettings } from './cameraSettings'
import { CarCamera, type Filmed } from './CarCamera'

const DELTA = 1 / 60
const road = { slope: 0, bank: 0, dirX: 0, dirZ: -1, isBeside: false, onGrass: false } as Filmed['road']

/** A car on a flat ground, heading north, and its camera. `drive` pushes it, in m/s²: forwards, and to its right. */
function setUp(speed: number) {
  const camera = new PerspectiveCamera()
  const chase = new CarCamera(camera, () => 0)
  const car = { position: new Vector3(), rotation: new Quaternion(), velocity: new Vector3(0, 0, -speed), heading: 0, road, spec: coupe }
  const film = () => chase.update({ ...car, forwardSpeed: -car.velocity.z } as Filmed, DELTA)
  const drive = (seconds: number, forwards = 0, right = 0) => {
    for (let t = 0; t < seconds; t += DELTA) {
      car.velocity.z -= forwards * DELTA
      car.velocity.x += right * DELTA
      car.position.addScaledVector(car.velocity, DELTA)
      film()
    }
    const lean = new Vector3(1, 0, 0).applyQuaternion(camera.quaternion).y
    return { gap: camera.position.z - car.position.z, fov: camera.fov, lean }
  }
  return { camera, car, chase, drive, film }
}

it('widens the view with speed, then narrows it a little when very fast', () => {
  const [still, fast, faster] = [0, cameraSettings.fast, cameraSettings.tunnel.full].map((speed) => setUp(speed).drive(2).fov)
  expect(still).toBeCloseTo(cameraSettings.fov[0]!)
  expect(fast).toBeCloseTo(cameraSettings.fov[1]!)
  expect(faster).toBeCloseTo(cameraSettings.fov[1]! - cameraSettings.tunnel.fov)
})

it('is left behind when accelerating, and comes closer when braking', () => {
  const [steady, faster, slower] = [0, 5, -9].map((push) => setUp(25).drive(1.5, push).gap)
  expect(faster).toBeGreaterThan(steady! + 0.1)
  expect(slower).toBeLessThan(steady! - 0.2)
})

it('creeps closer when braking hard for long, not for a tap', () => {
  const { drive } = setUp(50)
  const before = drive(1).gap
  const [tap, long] = [drive(0.4, -14).gap, drive(2.6, -14).gap]
  const { gap, surge, hardBraking } = cameraSettings
  expect(before - tap).toBeLessThan(0.15)
  expect(before - long).toBeGreaterThan(surge.gap + 0.6 * hardBraking.gap - (gap[0]! - gap[1]!))
  expect(before - long).toBeLessThan(surge.gap + hardBraking.gap)
})

it('does not pump when the gears change', () => {
  const [steady, shifting] = [setUp(15), setUp(15)]
  for (const { drive } of [steady, shifting]) drive(2, 5)
  for (let i = 0; i < 6; i++) {
    const isChanging = i % 3 === 0 // no push for a quarter of a second
    expect(Math.abs(shifting.drive(0.25, isChanging ? 0 : 5).gap - steady.drive(0.25, 5).gap)).toBeLessThan(0.06)
  }
})

it('leans into the bend', () => {
  expect(setUp(25).drive(1, 0, 8).lean).toBeLessThan(-0.01) // to the right: its right side goes down
  expect(setUp(25).drive(1, 0, -8).lean).toBeGreaterThan(0.01)
})

it('shakes more and more with speed, and not in town', () => {
  const [town, fast, faster] = [14, 36, 55].map((speed) => {
    const { drive, camera } = setUp(speed)
    drive(1)
    const before = camera.quaternion.clone()
    return Math.max(...Array.from({ length: 30 }, () => (drive(DELTA / 2), camera.quaternion.angleTo(before))))
  })
  expect(town).toBeLessThan(1e-4)
  expect(fast).toBeGreaterThan(0.001)
  expect(faster).toBeGreaterThan(fast! * 1.5)
  expect(faster).toBeLessThan(0.015) // still readable
})

it('shakes after a hit, then calms down', () => {
  const { car, camera, drive, film } = setUp(20)
  drive(1)
  const before = camera.quaternion.clone()
  car.velocity.z = -8
  film()
  film()
  expect(camera.quaternion.angleTo(before)).toBeGreaterThan(0.002)
  car.velocity.set(0, 0, 0)
  drive(4)
  const calm = camera.quaternion.clone()
  drive(0.1)
  expect(camera.quaternion.angleTo(calm)).toBeLessThan(0.0005)
})

it('starts afresh when the car is put somewhere else', () => {
  const { car, drive, film, camera } = setUp(30)
  drive(1, 0, 8)
  car.position.set(500, 0, 500)
  car.velocity.set(0, 0, 0)
  film()
  expect(camera.position.x).toBeCloseTo(500)
  expect(camera.fov).toBeCloseTo(cameraSettings.fov[0]!)
})

it('rides on the hood and at the eyes of the driver, whatever way the car leans', () => {
  const { length, height } = coupe.dimensions
  for (const view of ['hood', 'cockpit'] as const) {
    const { camera, car, chase, film } = setUp(0)
    chase.view = view
    car.position.set(10, 5, 20)
    film()
    const level = camera.position.clone().sub(car.position)
    expect(level.y).toBeGreaterThan(0.7 * height)
    expect(level.y).toBeLessThan(height)
    expect(Math.abs(level.z)).toBeLessThan(length / 2)
    expect(level.x > 0.2).toBe(view === 'cockpit') // sits on the right
    // A bump hardly shows.
    const before = camera.getWorldDirection(new Vector3())
    car.rotation.setFromAxisAngle(new Vector3(1, 0, 0), 0.02)
    film()
    expect(camera.getWorldDirection(new Vector3()).angleTo(before)).toBeLessThan(0.002)
    // Nose up for good: the eye keeps its place in the car.
    car.rotation.setFromAxisAngle(new Vector3(1, 0, 0), 0.3)
    for (let i = 0; i < 90; i++) film()
    const back = camera.position.clone().sub(car.position).applyQuaternion(car.rotation.clone().invert())
    expect(back.distanceTo(level)).toBeLessThan(1e-6)
    expect(camera.getWorldDirection(new Vector3()).y).toBeGreaterThan(0.2)
    expect(chase.horizon).toBeGreaterThan(0.5)
  }
})

it('goes round the car when the player turns it, and comes back once left alone on the move', () => {
  const { stays } = cameraSettings.look
  const still = setUp(0)
  const before = (still.film(), still.camera.position.clone())
  still.chase.swing(-180, 0)
  still.drive(stays + 3)
  expect(still.camera.position.z).toBeCloseTo(-before.z, 1) // in front, and it stays there
  expect(still.camera.position.y).toBeCloseTo(before.y, 1)
  still.chase.swing(0, 40)
  still.film()
  expect(still.camera.position.y).toBeGreaterThan(before.y + 1)
  still.chase.swing(0, -500)
  still.film()
  expect(still.camera.position.y).toBeGreaterThan(0.3) // never under the road

  const moving = setUp(20)
  moving.film()
  moving.chase.swing(90, 0)
  expect(moving.chase.ahead).toBe(0)
  expect(moving.drive(stays / 2).gap).toBeLessThan(1)
  expect(moving.drive(stays + 3).gap).toBeCloseTo(setUp(20).drive(2).gap, 1)
  expect(moving.chase.ahead).toBe(1)
})

it('turns the head of the driver, within limits', () => {
  const { chase, camera, film } = setUp(0)
  chase.view = 'cockpit'
  film()
  chase.swing(1000, 0)
  film()
  const way = camera.getWorldDirection(new Vector3())
  expect(way.x).toBeGreaterThan(0.9) // to the right
  expect(way.z).toBeLessThan(0) // still not behind
})

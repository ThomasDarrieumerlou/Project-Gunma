import { PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { beforeEach, expect, it, vi } from 'vitest'
import type { Car } from '../car'
import { coupe } from '../vehicles/coupe'
import { CarCamera } from '../view/CarCamera'
import { ScreenWeather } from '../view/ScreenWeather'
import { Cockpit } from './cockpit'

beforeEach(() => {
  const pen = new Proxy({}, { get: () => () => {}, set: () => true })
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => pen }) })
})

it('knows which spot of the windscreen each spot of the picture shows', () => {
  const cockpit = new Cockpit(coupe)
  const rotation = new Quaternion().setFromAxisAngle(new Vector3(0.1, 1, 0.05).normalize(), 0.8)
  const road = { slope: 0, bank: 0, dirX: 0, dirZ: -1, isBeside: false, onGrass: false }
  const car = { position: new Vector3(400, 30, -200), rotation, velocity: new Vector3(), heading: 0.8, forwardSpeed: 0, speed: 0, rpm: 1000, road, spec: coupe } as unknown as Car
  const camera = new PerspectiveCamera(60, 1.6, 0.3, 900)
  const eye = new CarCamera(camera, () => 0)
  eye.view = 'cockpit'
  eye.update(car, 1 / 60)
  cockpit.update(car, 0, new ScreenWeather(), 0, 1 / 60)
  cockpit.aim(camera)

  const { length, height } = coupe.dimensions
  const [[along, up], [topAlong, topUp]] = coupe.look.cabin
  const [foot, top] = [new Vector3(0, up * height, (along - 0.5) * length), new Vector3(0, topUp * height, (topAlong - 0.5) * length)]
  for (const [across, share] of [[0, 0.3], [0.4, 0.2], [-0.3, 0.6]] as const) {
    const spot = foot.clone().lerp(top, share).setX(across).applyQuaternion(rotation).add(car.position).project(camera)
    const seen = new Vector3(spot.x, spot.y, 1).applyMatrix3(cockpit.glass.toGlass)
    expect(seen.z).toBeGreaterThan(0)
    expect(seen.x / seen.z).toBeCloseTo(across, 3)
    expect(seen.y / seen.z).toBeCloseTo(share * foot.distanceTo(top), 3)
  }
  // Every wiper stays on the glass.
  const { size, wipers } = cockpit.glass
  for (const { x, y, z: reach } of wipers) {
    expect(y + reach).toBeLessThan(size.z)
    expect(Math.abs(x - reach)).toBeGreaterThan(0)
    expect(Math.abs(x)).toBeLessThan(size.x)
  }
})

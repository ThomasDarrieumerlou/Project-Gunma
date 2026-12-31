import { BoxGeometry, Mesh, MeshStandardMaterial, Quaternion, Vector3, type ShaderMaterial } from 'three'
import { expect, it } from 'vitest'
import type { Lamp } from '../scenery/carModel'
import { cameraSettings } from './cameraSettings'
import { LightTrails } from './LightTrails'

const { braking, driving } = cameraSettings.trail

function setUp() {
  const lamp: Lamp = { mesh: new Mesh(new BoxGeometry(0.4, 0.1, 0.1), new MeshStandardMaterial()), isFront: false, side: 1, color: 0, glow: 0xff0000, isBroken: false }
  const trails = new LightTrails([lamp, { ...lamp, isFront: true }])
  const [mesh] = trails.root.children as Mesh[]
  const { uniforms } = mesh!.material as ShaderMaterial
  const car = { velocity: new Vector3(0, 0, -40), rotation: new Quaternion() }
  const level = (isBraking: boolean, rush: number) => {
    trails.update(car, isBraking, rush, 10)
    return mesh!.visible ? (uniforms.level!.value as number) : 0
  }
  return { lamp, trails, car, level, uniforms }
}

it('leaves a trail only at speed, behind a lamp that works and is on', () => {
  const { lamp, trails, level } = setUp()
  expect(trails.root.children).toHaveLength(1)
  expect(level(false, 1)).toBe(0) // by day
  expect(level(true, 1)).toBeCloseTo(braking)
  expect(level(true, 0.5)).toBeCloseTo(braking / 2)
  expect(level(true, 0)).toBe(0)
  trails.setNight(1)
  expect(level(false, 1)).toBeCloseTo(driving)
  lamp.isBroken = true
  expect(level(true, 1)).toBe(0)
})

it('points backwards, and its end comes after the car in a bend', () => {
  const { trails, car, level, uniforms } = setUp()
  level(true, 1)
  const [start, end] = [uniforms.start!.value as Vector3, uniforms.end!.value as Vector3]
  expect(start.z).toBeGreaterThan(1)
  expect(end.distanceTo(start)).toBeLessThan(0.01)

  const right = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -0.3)
  car.rotation.copy(right)
  car.velocity.applyQuaternion(right)
  trails.update(car, true, 1, 1 / 60)
  expect(start.x).toBeCloseTo(0)
  expect(end.x).toBeGreaterThan(0.3) // where the car came from: on the inside of the bend
  level(true, 1)
  expect(end.x).toBeCloseTo(0)
})

import { Quaternion, Vector3 } from 'three'
import { expect, test } from 'vitest'
import type { Soil } from '../roadsides'
import { coupe } from '../vehicles/coupe'
import { Dust } from './Dust'

const carAt = (speed: number, onGrass: boolean, soil: Soil = 'gravel') => ({
  position: new Vector3(), rotation: new Quaternion(), velocity: new Vector3(0, 0, -speed), speed, isStanding: true, puddle: 0, ice: 0, dirt: 0, leaves: 0, readTyres: () => ({ slip: 0, slide: 0, isLocked: false }), spec: coupe,
  wheels: Array.from({ length: 4 }, () => ({ position: new Vector3(0, 0.3, 1), rotation: new Quaternion() })),
  road: { onGrass, soil, track: { isInTunnel: () => false }, index: 0 },
}) as unknown as Parameters<Dust['update']>[0]

/** Puffs in the air after half a second. */
function puffs(...car: Parameters<typeof carAt>): number {
  return puffsOn(0, ...car)
}

function puffsOn(wet: number, ...car: Parameters<typeof carAt>): number {
  const dust = new Dust()
  for (let i = 0; i < 30; i++) dust.update(carAt(...car), { wet, cover: 0 }, 500, 1 / 60)
  const state = dust.points.geometry.getAttribute('state')
  return Array.from({ length: state.count }, (_, i) => state.getX(i)).filter((spent) => spent < 1).length
}

test('dust rises beside the road only, and more on gravel', () => {
  expect(puffs(20, false)).toBe(0)
  expect(puffs(2, true)).toBe(0)
  expect(puffs(20, true, 'grass')).toBeGreaterThan(5)
  expect(puffs(20, true)).toBeGreaterThan(2 * puffs(20, true, 'grass'))
})

test('dust settles once back on the road', () => {
  const dust = new Dust()
  for (let i = 0; i < 30; i++) dust.update(carAt(20, true), { wet: 0, cover: 0 }, 500, 1 / 60)
  expect(dust.points.visible).toBe(true)
  for (let i = 0; i < 80; i++) dust.update(carAt(20, false), { wet: 0, cover: 0 }, 500, 1 / 60)
  expect(dust.points.visible).toBe(false)
})

test('a wet road sprays, more so at speed, and wet soil makes no dust', () => {
  expect(puffsOn(1, 5, false)).toBe(0)
  expect(puffsOn(1, 40, false)).toBeGreaterThan(20)
  expect(puffsOn(1, 40, false)).toBeGreaterThan(puffsOn(0.5, 40, false))
  expect(puffsOn(1, 20, true)).toBe(0)
})

test('snow flies on the road and beside it, once there is enough', () => {
  const flying = (cover: number, onGrass: boolean) => {
    const dust = new Dust()
    for (let i = 0; i < 30; i++) dust.update(carAt(20, onGrass, 'grass'), { wet: 0, cover }, 500, 1 / 60)
    return dust.points.visible
  }
  expect([flying(0.2, false), flying(1, false), flying(1, true)]).toEqual([false, true, true])
})

test('dead leaves fly behind a fast car, on a dry road more than on a wet one', () => {
  const flying = (leaves: number, speed: number, wet: number) => {
    const dust = new Dust()
    for (let i = 0; i < 30; i++) dust.update(Object.assign(carAt(speed, false), { leaves }), { wet, cover: 0 }, 500, 1 / 60)
    const state = dust.points.geometry.getAttribute('state')
    return Array.from({ length: state.count }, (_, i) => i).filter((i) => state.getX(i) < 1 && state.getZ(i) === 1).length
  }
  expect([flying(0, 30, 0), flying(0.3, 4, 0)]).toEqual([0, 0])
  expect(flying(0.3, 30, 0)).toBeGreaterThan(10)
  expect(flying(0.3, 30, 0.8)).toBeLessThan(flying(0.3, 30, 0) / 2)
})

test('sliding tyres smoke on a dry road, not on a wet one', () => {
  const smoking = (slide: number, wet: number) => {
    const dust = new Dust()
    for (let i = 0; i < 30; i++) dust.update(Object.assign(carAt(5, false), { readTyres: () => ({ slip: 9 * slide, slide, isLocked: false }) }), { wet, cover: 0 }, 500, 1 / 60)
    return dust.points.visible
  }
  expect([smoking(0, 0), smoking(1, 0), smoking(1, 1)]).toEqual([false, true, false])
})

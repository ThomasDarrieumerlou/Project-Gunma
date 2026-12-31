import { expect, test } from 'vitest'
import { Strain, strainLevels, type Effort } from './strain'
import { coupe } from './vehicles/coupe'

const rest: Effort = { speed: 0, cornering: 0, slide: 0, braking: 0, wet: 0 }

function after(seconds: number, effort: Partial<Effort>, strain = new Strain(coupe.strain, 0.5)): Strain {
  for (let i = 0; i < seconds * 60; i++) strain.step(1 / 60, { ...rest, speed: 25, ...effort })
  return strain
}

test('driving straight neither heats nor wears', () => {
  const { grip, braking, tyreHeat, tyreWear } = after(60, {})
  expect([grip, braking, tyreHeat, tyreWear]).toEqual([1, 1, 0, 0])
})

test('a long slide takes some grip, a normal bend hardly any, and heat goes away', () => {
  const hot = after(12, { slide: 1 })
  expect(hot.tyreHeat).toBeGreaterThan(0.9)
  expect(hot.grip).toBeLessThan(0.96)
  expect(after(60, { cornering: 0.6 }).grip).toBeGreaterThan(0.98)
  const { tyreWear } = hot
  after(60, {}, hot)
  expect(hot.tyreHeat).toBeLessThan(0.1)
  expect(hot.tyreWear).toBe(tyreWear) // worn for good
})

test('brakes fade when they are used again and again, front ones first, less in the rain', () => {
  const dry = after(8, { braking: 1 })
  expect(dry.braking).toBeLessThan(0.95)
  expect(dry.brakeHeat.rear).toBeLessThan(dry.brakeHeat.front)
  expect(after(8, { braking: 0.5, wet: 1 }).brakeHeat.front).toBeLessThan(after(8, { braking: 0.5 }).brakeHeat.front)
})

test('the setting goes from nothing to strong, never to a car that cannot turn', () => {
  const strain = after(1200, { slide: 1, braking: 1 })
  const losses = Object.values(strainLevels).map(({ impact }) => {
    strain.impact = impact
    return [1 - strain.grip, 1 - strain.braking]
  })
  expect(losses[0]).toEqual([0, 0])
  for (let i = 1; i < losses.length; i++) for (const k of [0, 1]) expect(losses[i]![k]).toBeGreaterThan(losses[i - 1]![k]!)
  expect(losses[1]![0]).toBeLessThan(0.15) // light, even with nothing left of the tyres
  strain.impact = 100
  expect(strain.grip).toBeGreaterThan(0.3)
  strain.renew()
  expect([strain.grip, strain.braking]).toEqual([1, 1])
})

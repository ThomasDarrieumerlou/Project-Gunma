import { expect, test } from 'vitest'
import { Backfire } from './backfire'

const spec = { from: 0.6, most: 4, onShift: 1, file: '' }

/** Bangs in a second, foot up or shifting, after some time with the foot down. */
function bangs(revs: number, seconds: number, then: { throttle: number; isShifting: boolean }): number {
  const backfire = new Backfire(spec, () => 0.9)
  for (let t = 0; t < seconds; t += 1 / 60) backfire.update({ revs, throttle: 1, isShifting: false }, 1 / 60)
  return Array.from({ length: 60 }, () => backfire.update({ revs, ...then }, 1 / 60)).filter((loudness) => loudness > 0).length
}

test('the exhaust fires when the foot lifts at high revs, and stops', () => {
  const lift = { throttle: 0, isShifting: false }
  expect(bangs(0.9, 1, lift)).toBeGreaterThan(1)
  expect(bangs(0.9, 1, lift)).toBeLessThanOrEqual(spec.most)
  expect(bangs(0.4, 1, lift)).toBe(0)
  expect(bangs(0.9, 0.1, lift)).toBe(0)
})

test('and once at a gear change, foot down', () => {
  expect(bangs(0.9, 1, { throttle: 1, isShifting: true })).toBe(1)
  expect(bangs(0.9, 1, { throttle: 1, isShifting: false })).toBe(0)
})

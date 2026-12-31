import { expect, test } from 'vitest'
import { grooves, placeOf, toneAt } from './melody'
import { coversOf, crossedAt, isCoated } from './strips'
import type { Track } from './track'

const LENGTH = 700
/** Two lanes of 3 m: one drives on the left. */
function road(more: Partial<Track> = {}, isTown = false): Track {
  const fill = <T>(value: T) => new Array<T>(LENGTH).fill(value)
  return {
    points: fill([0, 0, 0]), marks: [], bridges: [], carriageways: fill(6), lanes: fill(2), lanesAhead: fill(1),
    isUnder: () => false, isCrossing: () => false, isInTunnel: () => false, bedAt: () => null, roadsideAt: () => ({ isTown }), ...more,
  } as unknown as Track
}
const [own, other] = [-1.5, 1.5] // metres from the middle

test('an axle crosses the bars of its own lane, either way, and never twice', () => {
  const track = road({ marks: [{ at: 50, facing: 1, lane: 0, kind: 'bar', reason: 'deduced' }] })
  const crossed = (...[before, now, lateral]: [number, number, number]) => crossedAt(track, before, now, lateral, 0.7) === 'bar'
  expect([crossed(49.9, 50.1, own), crossed(50.1, 49.9, own)]).toEqual([true, true])
  expect([crossed(48, 49.9, own), crossed(50, 50.2, own), crossed(49.9, 50.1, other)]).toEqual([false, false, false])
})

test('the joints of a bridge go from one side to the other', () => {
  const track = road({ bridges: [{ from: 100, to: 120, thickness: 1, bed: [] }] })
  expect([99.9, 119.9].map((at) => [own, other].map((lateral) => crossedAt(track, at, at + 0.2, lateral, 0.7)))).toEqual([['joint', 'joint'], ['joint', 'joint']])
  expect(crossedAt(track, 109.9, 110.1, own, 0.7)).not.toBe('joint')
})

test('lids lie in towns only, and a wheel must be on one to feel it', () => {
  expect(coversOf(road())).toEqual([])
  const track = road({}, true)
  const covers = coversOf(track)
  expect(covers.length).toBeGreaterThan(8)
  const { at, shift } = covers[0]!
  const middle = Math.floor(at) + 0.5
  expect(crossedAt(track, middle - 0.1, middle + 0.1, shift! + 0.7, 0.7)).toBe('cover')
  expect(crossedAt(track, middle - 0.1, middle + 0.1, shift!, 0.7)).not.toBe('cover') // between the wheels
})

test('some repairs are felt at both ends', () => {
  const track = road()
  let seams = 0
  for (let at = 0; at < LENGTH - 1; at += 0.5) if (crossedAt(track, at, at + 0.5, own, 0.7) === 'seam') seams++
  expect(seams).toBeGreaterThan(1)
  expect(seams).toBeLessThan(LENGTH / 20)
})

test('red bands hold from where they are painted, on their lane', () => {
  const track = road({ marks: [{ at: 60, facing: 1, lane: 0, kind: 'grip', reason: 'deduced' }, { at: 80, facing: -1, lane: 0, kind: 'grip', reason: 'deduced' }] })
  expect([57, 58, 59, 60].map((i) => isCoated(track, i, own))).toEqual([false, true, true, false])
  expect([79, 80, 81, 82].map((i) => isCoated(track, i, other))).toEqual([false, true, true, false])
  expect(isCoated(track, 59, other)).toBe(false)
})

test('the road sings in tune at 50 km/h, higher when faster, and for both ways', () => {
  const marks = ([1, -1] as const).map((facing) => ({ at: facing > 0 ? 100 : 420, facing, lane: 0, kind: 'melody' as const, reason: 'mapped' as const }))
  const track = road({ marks })
  const nominal = 50 / 3.6
  const first = grooves[0]!
  const [there, back] = marks.map((mark) => placeOf(mark, first.from + 1)) as [number, number]
  expect(toneAt(track, there, own, nominal)).toBeCloseTo(first.hertz)
  expect(toneAt(track, back, other, nominal)).toBeCloseTo(first.hertz)
  expect(toneAt(track, there, own, 2 * nominal)).toBeCloseTo(2 * first.hertz)
  expect([toneAt(track, 99, own, nominal), toneAt(track, placeOf(marks[0]!, first.to + 0.1), own, nominal), toneAt(track, 600, own, nominal)]).toEqual([0, 0, 0])
  // It fits between both notes painted beside the lake.
  expect(placeOf(marks[0]!, grooves.at(-1)!.to)).toBeLessThan(100 + 314)
})

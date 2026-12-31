import { expect, test } from 'vitest'
import { POSE_SIZE } from './pose'
import { Stream } from './Stream'

const poseAt = (z: number) => {
  const pose = new Float32Array(POSE_SIZE)
  pose[2] = z
  pose[6] = 1
  return pose
}
const FRAME = 1000 / 60

/** A car at 30 m/s seen through a network. Returns the metres it moved in each picture, once settled, and how far behind it was. */
function watch({ jitter = 0, loss = 0, skew = 0 }, seconds = 20) {
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const stream = new Stream()
  const coming: { at: number; stamp: number }[] = []
  for (let stamp = 0; stamp < seconds * 1000; stamp += 50) if (random() >= loss) coming.push({ stamp, at: stamp + 40 + jitter * random() })
  coming.sort((a, b) => a.at - b.at)
  const [out, steps, delays] = [new Float32Array(POSE_SIZE), [] as number[], [] as number[]]
  let before = 0
  for (let now = 0; now < seconds * 1000; now += FRAME) {
    while (coming[0] && coming[0].at <= now) stream.add(coming[0].stamp + skew, poseAt(0.03 * coming.shift()!.stamp), now)
    if (!stream.at(now, out)) continue
    if (now > 5000) {
      steps.push(out[2]! - before)
      delays.push(now - out[2]! / 0.03)
    }
    before = out[2]!
  }
  return { least: Math.min(...steps), most: Math.max(...steps), delay: Math.max(...delays) }
}

test.each([
  ['a perfect network', {}, 0.02, 110],
  ['a clock an hour ahead', { skew: 3_600_000 }, 0.02, 110],
  ['a network as irregular as 4G, that loses one pose out of ten', { jitter: 60, loss: 0.1 }, 0.12, 180],
])('a car at a steady speed looks steady through %s', (_, network, tolerance, slowest) => {
  const { least, most, delay } = watch(network)
  const expected = (30 * FRAME) / 1000 // half a metre
  expect(least).toBeGreaterThan(expected * (1 - tolerance))
  expect(most).toBeLessThan(expected * (1 + tolerance))
  expect(delay).toBeLessThan(slowest)
})

test('a silent car goes on for a moment, then stops rather than driving away', () => {
  const [stream, out] = [new Stream(), new Float32Array(POSE_SIZE)]
  for (let i = 0; i <= 20; i++) stream.add(50 * i, poseAt(1.5 * i), 50 * i)
  for (let now = 1000; now < 5000; now += FRAME) stream.at(now, out)
  expect(out[2]).toBeGreaterThan(30)
  expect(out[2]).toBeLessThan(37)
  expect(stream.silence(5000)).toBe(4000)
  stream.add(500, poseAt(0), 5000) // too late to matter
  expect(stream.latest![2]).toBe(30)
})

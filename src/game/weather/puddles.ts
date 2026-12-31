import { MathUtils } from 'three'
import { noiseAt } from '../scenery/surfaces'
import type { Track } from '../track'

const { clamp, lerp, smoothstep } = MathUtils
const FLAT = [0.008, 0.045] as const // rise per metre: water stays on the first, runs away on the second
const DIP = [0.03, 0.25] as const // metres below the road on both sides
const TILTED = 0.03 // rise per metre across: all the water goes to the low edge

/** For each point, how much water stays on the left edge, in the middle and on the right edge, 0 to 1. From the real heights of the road. */
const pools = new WeakMap<Track, Float32Array>()

function poolsOf(track: Track): Float32Array {
  let values = pools.get(track)
  if (values) return values
  const { points, banks } = track
  const heightAt = (i: number) => points[clamp(i, 0, points.length - 1)]![1]
  values = new Float32Array(points.length * 3)
  for (let i = 0; i < points.length; i++) {
    if (track.isUnder(i) || track.isInTunnel(i)) continue
    const flat = 1 - smoothstep(Math.abs(heightAt(i + 10) - heightAt(i - 10)) / 20, ...FLAT)
    const dip = smoothstep((heightAt(i - 15) + heightAt(i + 15)) / 2 - heightAt(i), ...DIP)
    const water = Math.min(1, 0.65 * flat + 0.6 * dip)
    const tilt = clamp(banks[i]! / TILTED, -1, 1) // the left is low when it is positive
    values.set([0.55 + 0.45 * tilt, 0.3, 0.55 - 0.45 * tilt].map((share) => share * water), 3 * i)
  }
  pools.set(track, values)
  return values
}

/** How much water stays at a point of the road, 0 to 1. `lateral`: metres to the right of its centre. */
export function poolAt(track: Track, index: number, lateral: number): number {
  const values = poolsOf(track)
  const edge = (lateral < 0 ? track.leftPaved : track.rightPaved)[index]!
  return lerp(values[3 * index + 1]!, values[3 * index + (lateral < 0 ? 0 : 2)]!, Math.min(1, Math.abs(lateral) / edge))
}

/** Depth of the puddle at a spot of the road, 0 to 1. The same sum as `PUDDLE`, in GLSL: the car feels what is drawn. */
export function puddleAt(track: Track, index: number, lateral: number, x: number, z: number, spread: number): number {
  if (spread <= 0) return 0
  const pool = poolAt(track, index, lateral)
  return pool > 0 ? smoothstep(pool + noiseAt(z / 23, x / 23) - lerp(2.2, 1.1, spread), 0, 0.12) : 0
}

/** The wettest edge of the road at a point, 0 to 1. */
export const dampAt = (track: Track, index: number): number => Math.max(poolAt(track, index, -Infinity), poolAt(track, index, Infinity))

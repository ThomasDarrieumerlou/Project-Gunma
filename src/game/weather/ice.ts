import { MathUtils } from 'three'
import { noiseAt } from '../scenery/surfaces'
import type { Track } from '../track'
import { dampAt } from './puddles'

const { clamp, lerp, smoothstep } = MathUtils
/** How easily each kind of place freezes: anywhere, in a hollow that keeps water, in the shade of a slope to the south. A bridge always does. */
const FROST = { anywhere: 0.32, hollow: 0.3, shade: 0.45 }
const HILL = [1.5, 5] as const // metres above the road: from there it gives shade, and from there it hides the winter sun
/** Value of the vertex attribute in a tunnel: no water, snow nor ice. */
export const SHELTERED = -1

const frosts = new WeakMap<Track, Float32Array>()

/** How easily black ice forms at a point of the road, 0 to 1, or SHELTERED. */
export function frostAt(track: Track, index: number): number {
  let values = frosts.get(track)
  if (!values) {
    values = Float32Array.from(track.points, (_, i) => {
      if (track.isInTunnel(i)) return SHELTERED
      if (track.bridges.some(({ from, to }) => i >= from && i <= to)) return 1
      const [dirX] = track.directionAt(i)
      // North is -z: the right of a road that goes west is north, its left is south.
      const south = (['left', 'right'] as const).map((side, k) => Math.max(0, (k ? 1 : -1) * dirX) * smoothstep((track.verges[side][i]?.at(-1) ?? 0) / 100, ...HILL))
      return clamp(FROST.anywhere + FROST.hollow * dampAt(track, i) + FROST.shade * Math.max(...south), 0, 1)
    })
    frosts.set(track, values)
  }
  return values[index]!
}

/** Black ice at a spot of the road, 0 to 1. The same sum as `ICE`, in GLSL: the car feels what is drawn. */
export function iceAt(frost: number, x: number, z: number, spread: number): number {
  return spread > 0 && frost > 0 ? smoothstep(frost + noiseAt(z / 47, x / 47) - lerp(2.2, 1.1, spread), 0, 0.12) : 0
}

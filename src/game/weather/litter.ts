// Dead leaves on the roads: they come from the broadleaf trees beside them, gather on the edges and leave where wheels pass.
import { MathUtils } from 'three'
import type { GroundSurface } from '../scenery/surfaces'
import { litterSettings } from '../scenery/surfaceSettings'
import type { Track } from '../track'
import { dampAt } from './puddles'

const { clamp, lerp, smoothstep } = MathUtils

const STEP = 4 // road points between two looks at the trees
const AROUND = 2 // looks averaged on each side: no straight limit across the road

/** For each road, what falls on its left and right edges, 0 to 1. */
const sheds = new WeakMap<Track, Float32Array>()

/** Once the trees are planted: finds the leaves that a road gets between two points. Without this call, it has none. */
export function gatherLeaves(track: Track, ground: Pick<GroundSurface, 'leafyAt'>, from = 0, to = track.points.length - 1, settings = litterSettings): void {
  const { points } = track
  const count = Math.ceil(points.length / STEP) + 1
  const [first, last] = [Math.max(0, Math.floor(from / STEP) - AROUND), Math.min(count - 1, Math.floor(to / STEP) + 1 + AROUND)]
  const seen = new Float32Array(count * 2)
  for (let k = first; k <= last; k++) {
    const i = Math.min(points.length - 1, k * STEP)
    if (track.isInTunnel(i)) continue
    const [x, , z] = points[i]!
    const [dirX, dirZ] = track.directionAt(i)
    for (const side of [0, 1]) {
      const edge = (side ? track.rightPaved : track.leftPaved)[i]!
      let sum = 0
      for (const away of settings.from) {
        const offset = (side ? 1 : -1) * (edge + away)
        sum += ground.leafyAt(x - dirZ * offset, z + dirX * offset)
      }
      seen[2 * k + side] = sum / settings.from.length
    }
  }
  let values = sheds.get(track)
  if (!values) sheds.set(track, (values = new Float32Array(points.length * 2)))
  const smoothAt = (k: number, side: number) => {
    let sum = 0
    for (let near = k - AROUND; near <= k + AROUND; near++) sum += seen[2 * clamp(near, 0, count - 1) + side]!
    return sum / (2 * AROUND + 1)
  }
  for (let i = from; i <= to; i++) {
    if (track.isInTunnel(i)) continue
    const k = Math.floor(i / STEP)
    // The far side sends some across.
    const [left, right] = [0, 1].map((side) => lerp(smoothAt(k, side), smoothAt(k + 1, side), i / STEP - k)) as [number, number]
    const hollow = 1 + settings.hollow * dampAt(track, i)
    values[2 * i] = clamp(((0.8 * left + 0.2 * right) / settings.full) * hollow, 0, 1)
    values[2 * i + 1] = clamp(((0.8 * right + 0.2 * left) / settings.full) * hollow, 0, 1)
  }
}

/** Leaves that a point of the road gets in the middle of autumn, 0 to 1. `lateral`: metres to the right of its centre. */
export function shedAt(track: Track, index: number, lateral: number): number {
  const values = sheds.get(track)
  if (!values) return 0
  const edge = (lateral < 0 ? track.leftPaved : track.rightPaved)[index]!
  const across = clamp(lateral / edge, -1, 1)
  return lerp(values[2 * index]!, values[2 * index + 1]!, (across + 1) / 2)
}

/** How thick the leaves lie at a spot of the road, 0 to 1: as `LEAVES` in GLSL, without its small patches. `fallen`: by the season. */
export function litterAt(track: Track, index: number, lateral: number, fallen: number): number {
  if (!fallen) return 0
  const across = Math.abs(lateral) / (lateral < 0 ? track.leftPaved : track.rightPaved)[index]!
  const { middle, gather } = litterSettings
  return fallen * shedAt(track, index, lateral) * lerp(middle, 1, smoothstep(across, gather[0]!, gather[1]!))
}

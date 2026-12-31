// Which grass grows where: read from the roads, the map of what grows there and the trees of the game.
import { MathUtils } from 'three'
import type { Pavement } from '../../pavement'
import { POINT_SPACING, type MapData, type Track } from '../../track'
import { noiseAt } from '../surfaces'
import type { Terrain } from '../terrain'
import { grassSettings, type BladeId } from './plantSettings'
import { findWays } from './ways'

const CELL = 16 // metres, for the roads around
const EVERY = 3 // road points
const ROAD = 20 // metres: a road further from its middle has no say
const BANK = 9 // metres beyond the asphalt: further, only the terrain is known
const YARD = 14 // metres around the corners of a house

export interface Tuft {
  y: number
  blade: BladeId
  /** Metres. */
  height: number
}

interface Near {
  track: Track
  index: number
  x: number
  z: number
}

export class Meadow {
  private readonly roads = new Map<number, Near[]>()
  private readonly yards = new Set<number>()
  private readonly isOnWay: (x: number, z: number) => boolean

  constructor(
    tracks: Track[],
    private readonly terrain: Terrain,
    private readonly pavement: Pavement,
    private readonly data: Pick<MapData, 'branches' | 'sights' | 'buildings' | 'water'>,
    private readonly settings = grassSettings,
  ) {
    this.isOnWay = findWays(data, 0.4)
    for (const track of tracks) {
      for (let index = 0; index < track.points.length; index += EVERY / POINT_SPACING) {
        const [x, , z] = track.points[index]!
        const near = this.roads.get(keyOf(x, z))
        const spot = { track, index, x, z }
        if (near) near.push(spot)
        else this.roads.set(keyOf(x, z), [spot])
      }
    }
    for (const [x, z] of data.buildings.flatMap(({ outline }) => outline)) {
      for (const dx of [-YARD, 0, YARD]) for (const dz of [-YARD, 0, YARD]) this.yards.add(keyOf(x + dx, z + dz))
    }
  }

  /** What `growAt` needs to know of the roads around a square of `size` metres: a list for each road. */
  roadsAround(x: number, z: number, size: number): Near[][] {
    const found = new Map<Track, Near[]>()
    for (let dx = -CELL; dx < size + 2 * CELL; dx += CELL) {
      for (let dz = -CELL; dz < size + 2 * CELL; dz += CELL) {
        for (const near of this.roads.get(keyOf(x + dx, z + dz)) ?? []) {
          const list = found.get(near.track)
          if (list) list.push(near)
          else found.set(near.track, [near])
        }
      }
    }
    return [...found.values()]
  }

  /** Null where nothing grows, or for a tuft too many. `luck`: three numbers from 0 to 1. Runs hundreds of times per frame: the cheapest questions first. */
  growAt(x: number, z: number, roads: Near[][], luck: readonly [number, number, number]): Tuft | null {
    const { settings, terrain } = this
    const { share } = settings
    // The closest road decides. None of them may be under the grass.
    let edge = Infinity
    let isTown = false
    let from: Near | null = null
    let at = 0
    let way: -1 | 1 = 1
    for (const road of roads) {
      let gap = ROAD * ROAD
      let near: Near | null = null
      for (let i = 0; i < road.length; i++) {
        const spot = road[i]!
        const away = (spot.x - x) * (spot.x - x) + (spot.z - z) * (spot.z - z)
        if (away < gap) [gap, near] = [away, spot]
      }
      if (!near) continue
      const { track } = near
      const { index, lateral } = track.locate(x, z, near.index, EVERY / POINT_SPACING)
      const side = lateral < 0 ? -1 : 1
      const beyond = Math.abs(lateral) - (side < 0 ? track.leftPaved : track.rightPaved)[index]!
      if (beyond > edge) continue
      if (beyond < settings.from * (0.7 + 0.6 * luck[1])) return null
      edge = beyond
      from = near
      at = index
      way = side
      isTown = track.roadsideAt(index, side).isTown
    }

    const kind = terrain.vegetation?.at(x, z) ?? 'none'
    if ((kind === 'field' || kind === 'paddy') && edge > 3) return null
    const patch = noiseAt(x / 37, z / 37)
    let blade: BladeId = 'tall'
    let part = share.open
    if (isTown || this.yards.has(keyOf(x, z))) [blade, part] = ['short', share.short]
    else if (edge < settings.mown) [blade, part] = ['medium', share.edge]
    else if (terrain.surface.treesAt(x, z) > 0.35) [blade, part] = [patch + 0.25 * (luck[1] - 0.5) > 0.5 ? 'sasa' : 'fern', share.woods * MathUtils.smoothstep(Math.abs(patch - 0.5), 0.02, 0.14)]
    else if (kind === 'orchard') blade = 'medium'
    else if (edge > settings.susukiFrom && patch > settings.susukiAbove) [blade, part] = ['susuki', 0.35 * share.open]
    if (luck[0] > part) return null

    // Only for what is left, one out of two or three.
    if (from) {
      const { track } = from
      if (edge < settings.gravel * (0.7 + 0.6 * luck[1]) && (track.roadsideAt(at, way).soil === 'gravel' || (edge < settings.gutter && track.hasGutter(at, way)))) return null
      if (track.isInTunnel(at) || track.isUnder(at) || track.bridges.some((bridge) => at >= bridge.from && at <= bridge.to)) return null
    }
    const ground = terrain.heightAt(x, z)
    if (Math.max(Math.abs(terrain.heightAt(x + 1, z) - ground), Math.abs(terrain.heightAt(x, z + 1) - ground)) > settings.steepest) return null
    const y = (edge < BANK && from?.track.groundBeside(x, z, from.index)?.height) || ground
    if (this.data.water.some(({ level }) => y < level + 0.1 && y > level - 5)) return null
    if (this.isOnWay(x, z) || this.pavement.groundAt(x, z)) return null
    const [low, high] = settings.blades[blade].height
    return { y, blade, height: MathUtils.lerp(low, high, 0.6 * luck[2] + 0.4 * patch) }
  }
}

const keyOf = (x: number, z: number) => Math.floor(x / CELL) * 65536 + Math.floor(z / CELL)

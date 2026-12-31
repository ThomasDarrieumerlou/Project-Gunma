import { MathUtils } from 'three'
import type { Track } from '../track'

const { lerp, smoothstep, clamp } = MathUtils

export const windSettings = {
  /** Degrees it turns to each side of the wind of the season, slowly. */
  wanders: 35,
  /** Seconds to turn to the wind of another season. */
  turns: 20,
  /** Share of the wind in a valley and on a height, and the metres where these are. */
  valley: { share: 0.7, height: 400 },
  summit: { share: 1.15, height: 1150 },
  bridge: 1.3,
  /** What is left behind a hill, and in the woods. */
  hill: 0.5,
  woods: 0.65,
  /** Nothing blows harder than this, wherever it is. */
  most: 1.3,
  /** Metres at the top of a tree in a storm: how far it leans, and how far it swings around. */
  trees: { lean: 0.3, swing: 0.3 },
}

const HILL = [1.5, 6] as const // metres above the road
const WOODS = [0.25, 0.7] as const // density

const NAMES = ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-ouest', 'ouest', 'nord-ouest']
/** `from`: degrees, 0 is north and 90 east. */
export const nameOfWind = (from: number) => NAMES[Math.round(MathUtils.euclideanModulo(from, 360) / 45) % 8]!

/** How much of the wind reaches a height, 1 in the middle. */
export const windAtHeight = (height: number, { valley, summit } = windSettings) =>
  lerp(valley.share, summit.share, smoothstep(height, valley.height, summit.height))

/** How much of the wind reaches the car. `to`: where it goes. `woods`: density of the trees around, 0 to 1. */
export function exposureAt(track: Pick<Track, 'bridges' | 'directionAt' | 'verges'>, index: number, height: number, woods: number, to: { x: number; z: number }, settings = windSettings): number {
  let share = windAtHeight(height, settings)
  if (track.bridges.some((bridge) => index >= bridge.from && index <= bridge.to)) share *= settings.bridge
  else {
    const [dirX, dirZ] = track.directionAt(index)
    const across = dirX * to.z - dirZ * to.x // above 0, it comes from the left
    const hill = (track.verges[across > 0 ? 'left' : 'right'][index]?.at(-1) ?? 0) / 100
    share *= lerp(1, settings.hill, Math.abs(across) * smoothstep(hill, ...HILL))
    share *= lerp(1, settings.woods, smoothstep(woods, ...WOODS))
  }
  return clamp(share, 0, settings.most)
}

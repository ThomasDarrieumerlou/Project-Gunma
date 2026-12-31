import { MARKING } from '../roadStandards'
import { POINT_SPACING, type Track } from '../track'
import { curvatureAt } from './wear'

/**
 * Where hatching keeps cars off asphalt that is not a lane: a widening of the road, or the wide side of a bend.
 * `room`: at each point, metres between the edge line and the edge of the asphalt, 0 where cars may stop or turn.
 */
export function findZebras(room: number[], points: Track['points'], settings = MARKING.zebra): boolean[] {
  const isBend = points.map((_, i) => curvatureAt(points, i) > 1 / settings.radius)
  const isWide = room.map((metres) => metres >= settings.room)
  // Along a whole straight, a wide edge is only a wide edge.
  const isShort = keepRuns(isWide, (length) => length <= settings.longest)
  return keepRuns(isWide.map((wide, i) => wide && (isShort[i]! || isBend[i]!)), (length) => length >= settings.shortest)
}

/** Keeps the stretches of `true` whose length in metres is accepted. */
function keepRuns(values: boolean[], accepts: (metres: number) => boolean): boolean[] {
  const kept = values.map(() => false)
  for (let from = 0, to = 0; from < values.length; from = to + 1) {
    for (to = from; values[to]; ) to++
    if (to > from && accepts((to - from) * POINT_SPACING)) kept.fill(true, from, to)
  }
  return kept
}

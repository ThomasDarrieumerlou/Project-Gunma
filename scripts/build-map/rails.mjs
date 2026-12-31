// Where the guard rails stand: OpenStreetMap first, then the danger beside the road where the map says nothing.
import { POINT_SPACING } from '../../src/game/track.ts'
import { dropShort } from './geometry.mjs'

// Tuned on 7.5 km of Haruna where the rails are mapped: agrees with the map on 85 % of the road sides.
const DROP = 2 // metres down to the ground beside the road
const DROP_REACH = 10 // looked for up to this far from the edge
const DROP_EVERY = 4 / POINT_SPACING // road points between two readings
const BEND_RADIUS = 50 // outside of a bend tighter than this, a small drop is enough
const BEND_DROP = 0.5
const GAP = 40 // no rail is interrupted for less
const SHORTEST = 16

const MAPPED_REACH = 6 // furthest a mapped rail can be from the edge of its road
const INNER = 1.5 // a rail this far inside a bay separates it from the lanes
const TUNNEL_APPROACH = 20

/** Replaces the runs of `value` shorter than `length` points, except at both ends of the road. */
function dropShortRuns(flags, value, length) {
  let start = 0
  for (let i = 1; i < flags.length; i++) {
    if (flags[i] === flags[start]) continue
    if (flags[start] === value && start > 0 && i - start < length) flags.fill(!value, start, i)
    else start = i
    if (flags[i] !== flags[start]) start = i
  }
  return flags
}

/** Joins two pieces of the same kind less than `length` points apart. */
function fillGaps(values, length) {
  let last = -1
  values.forEach((value, i) => {
    if (value === null) return
    if (last >= 0 && values[last] === value && i - last <= length) values.fill(value, last, i)
    last = i
  })
}

/** Places each mapped rail along the road: for each side, 'edge', 'inner' (between the lanes and a bay) or null. */
function placeMapped(rails, { line, rights, edges }) {
  const placed = { left: line.map(() => null), right: line.map(() => null) }
  for (const rail of rails) {
    const spots = rail.slice(1).flatMap((to, k) => {
      const steps = Math.max(1, Math.ceil(to.distanceTo(rail[k]) / 3))
      return Array.from({ length: steps + 1 }, (_, n) => rail[k].clone().lerp(to, n / steps))
    })
    const hits = []
    for (const spot of spots) {
      let index = 0
      let best = Infinity
      for (let i = 0; i < line.length; i++) {
        const gap = (line[i].x - spot.x) ** 2 + (line[i].z - spot.z) ** 2
        if (gap >= best) continue
        best = gap
        index = i
      }
      const across = (spot.x - line[index].x) * rights[index].x + (spot.z - line[index].z) * rights[index].z
      const side = across < 0 ? 'left' : 'right'
      if (Math.sqrt(best) <= edges[side][index] + MAPPED_REACH) hits.push({ side, index, depth: edges[side][index] - Math.abs(across) })
    }
    // A long rail drawn straight past a lay-by does not close it: only one made for the bay does.
    const kind = hits.filter(({ depth }) => depth > INNER).length > hits.length / 2 ? 'inner' : 'edge'
    for (const { side, index } of hits) placed[side][index] = kind
  }
  for (const side of ['left', 'right']) fillGaps(placed[side], 12 / POINT_SPACING)
  return placed
}

/** Curvature with a sign: positive when the road turns right. */
export function signedCurvature(line, i) {
  const reach = 12 / POINT_SPACING
  const [a, b, c] = [line[Math.max(0, i - reach)], line[i], line[Math.min(line.length - 1, i + reach)]]
  const turn = Math.atan2(c.z - b.z, c.x - b.x) - Math.atan2(b.z - a.z, b.x - a.x)
  return Math.atan2(Math.sin(turn), Math.cos(turn)) / (reach * POINT_SPACING)
}

/**
 * Rails as { from, to, side, inner, reason }. `inner`: between the lanes and a bay.
 * `road` has line, rights, edges, tunnels, the flags isBridge and isJunction, and the walls beside it.
 */
export async function findRails(road, mapped, heightAt) {
  const { line, rights, edges, tunnels, isBridge, isJunction, walls } = road
  const placed = placeMapped(mapped, road)
  const nearTunnel = line.map((_, i) =>
    tunnels.some(({ from, to }) => i >= from - TUNNEL_APPROACH / POINT_SPACING && i <= to + TUNNEL_APPROACH / POINT_SPACING),
  )

  const rails = []
  for (const side of ['left', 'right']) {
    const sign = side === 'left' ? -1 : 1
    const readings = await Promise.all(
      line.filter((_, i) => i % DROP_EVERY === 0).map(async (p, k) => {
        const i = k * DROP_EVERY
        const at = (d) => heightAt(p.x + rights[i].x * sign * d, p.z + rights[i].z * sign * d)
        const edge = edges[side][i]
        const outside = await Promise.all(Array.from({ length: DROP_REACH }, (_, k) => at(edge + k + 1)))
        return (await at(edge - 0.5)) - Math.min(...outside)
      }),
    )
    const drops = line.map((_, i) => readings[Math.floor(i / DROP_EVERY)])
    const outwards = line.map((_, i) => -sign * signedCurvature(line, i))
    const isDangerous = drops.map((drop, i) => drop >= DROP || (outwards[i] > 1 / BEND_RADIUS && drop >= BEND_DROP))
    dropShortRuns(isDangerous, false, GAP / POINT_SPACING)
    dropShortRuns(isDangerous, true, SHORTEST / POINT_SPACING)

    const reasons = line.map((_, i) => {
      if (placed[side][i]) return 'mapped'
      if (isBridge[i]) return 'bridge'
      if (nearTunnel[i]) return 'tunnel'
      // A rail mapped across the road means that someone looked here: this side has none.
      if (placed.left[i] || placed.right[i] || isJunction[i] || walls[side][i] || !isDangerous[i]) return null
      return drops[i] >= DROP || outwards[i] <= 1 / BEND_RADIUS ? 'drop' : 'bend'
    })
    const isInner = placed[side].map((kind) => kind === 'inner')
    for (let from = 0; from < line.length; from++) {
      if (!reasons[from]) continue
      let to = from
      while (reasons[to + 1] === reasons[from] && isInner[to + 1] === isInner[from]) to++
      rails.push({ from, to, side: sign, inner: isInner[from], reason: reasons[from] })
      from = to
    }
  }
  return rails.sort((a, b) => a.from - b.from)
}

const HAIRPIN = 1 / 35 // outside of a bend tighter than this, above a big drop: concrete
const DEEP = 3 // metres
const STRAIGHT = 1 / 150 // cables only hold where the road hardly turns
const VIEW = 60 / POINT_SPACING // shortest straight worth the cables
const LEAST = 24 / POINT_SPACING // no kind changes for less

/**
 * Cuts the rails of a road by `kind`. A mapped one is a steel beam: that is what OpenStreetMap means by guard rail.
 * The others are deduced from the place. `fixes`: as for the roadsides, with `rail`.
 */
export function chooseKinds({ line, rails, verges }, roadsides, { isShore }, fixes = []) {
  const curvature = line.map((_, i) => signedCurvature(line, i))
  const isStraight = curvature.map(() => false)
  for (let from = 0, to = 0; from < line.length; from = to + 1) {
    for (to = from; Math.abs(curvature[to]) < STRAIGHT; ) to++
    if (to - from >= VIEW) isStraight.fill(true, from, to)
  }
  return rails.flatMap((rail) => {
    const { from, to, side, reason } = rail
    const heights = side < 0 ? verges.left : verges.right
    const kindAt = (i) => {
      if (reason === 'bridge') return 'parapet'
      if (reason === 'tunnel') return 'concrete'
      if (reason === 'mapped') return 'beam'
      if (roadsides.some((r) => r.side === side && r.isTown && i >= r.from && i <= r.to)) return 'pipe'
      if (-side * curvature[i] > HAIRPIN && Math.min(0, ...heights[i]) < -DEEP) return 'concrete'
      return isStraight[i] || (isShore(line[i].x, line[i].z) && Math.abs(curvature[i]) < 4 * STRAIGHT) ? 'cable' : 'beam'
    }
    const kinds = dropShort(Array.from({ length: to - from + 1 }, (_, k) => kindAt(from + k)), LEAST).map((kind, k) =>
      fixes.findLast((f) => f.rail && f.side === side && from + k >= f.from && from + k <= f.to)?.rail ?? kind)
    const pieces = []
    kinds.forEach((kind, k) => {
      if (pieces.at(-1)?.kind === kind) pieces.at(-1).to = from + k
      else pieces.push({ ...rail, from: from + k, to: from + k, kind })
    })
    return pieces
  })
}

const POSTS = { apart: 25, bend: 1 / 40 } // metres between two delineators, and the bends that get some
const ENDS = 12 / POINT_SPACING
const CLEAR = 3 / POINT_SPACING // from a rail
const WALL = 0.8 // metres: ground that rises more right beside the road leaves no room

/** The few delineators of a road: outside its tight bends, out of town, without a rail nor a wall. */
export function listDelineators({ line, rails, tunnels, verges }, roadsides) {
  return [-1, 1].flatMap((side) => {
    const isTaken = line.map(() => false)
    const take = ({ from, to }) => isTaken.fill(true, Math.max(0, from - CLEAR), to + CLEAR + 1)
    for (const stretch of [...rails, ...roadsides.filter((r) => r.isTown)]) if (stretch.side === side) take(stretch)
    tunnels.forEach(take)
    for (const end of [0, line.length - 1]) take({ from: end - ENDS, to: end + ENDS }) // a bend cannot be measured there
    const heights = side < 0 ? verges.left : verges.right
    line.forEach((_, i) => {
      if (Math.max(0, ...heights[i].slice(0, 2)) > WALL) isTaken[i] = true
    })
    const found = []
    let last = -Infinity
    line.forEach((_, i) => {
      if (isTaken[i] || -side * signedCurvature(line, i) < POSTS.bend || (i - last) * POINT_SPACING < POSTS.apart) return
      last = i
      found.push({ at: i, side })
    })
    return found
  })
}

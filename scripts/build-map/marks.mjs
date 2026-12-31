// What is painted on the lanes, from the official rules first, then as Japan paints it at such a place.
// A mark is { at, facing, lane, kind, reason }: `at` is its far end, `lane` counts from the left of the driver, null for the middle.
import { groundMark } from '../../src/game/groundMarks.ts'
import { GROUND } from '../../src/game/roadStandards.ts'
import { POINT_SPACING } from '../../src/game/track.ts'
import { runsOf } from './road.mjs'
import { createFinder, findBends, HAIRPIN } from './signs.mjs'

const ROOM = 2 // metres left between two marks
const SAME_JUNCTION = 25 // links closer than that belong to the same junction
const LOOK = 15 // metres along a road that tell where it goes
const TURNED = Math.PI / 5 // from this angle, going to another road is a turn
const BACK = (5 * Math.PI) / 6 // from this one, it is a U-turn

const toPoints = (metres) => Math.round(metres / POINT_SPACING)

/** One list of marks per road. `placed` and `signals` come from signs.mjs and the country's source. */
export function listMarks(roads, placed, signals) {
  const find = createFinder(roads)
  const lights = signals.flatMap((spot) => find(spot, 15) ?? [])
  const isLit = (road, at) => lights.some((l) => l.road === road && Math.abs(l.index - at) * POINT_SPACING < GROUND.crossing.first)
  return roads.map((road, i) => {
    const marks = []
    const { crossings, stops, limits } = placed[i]
    const place = createPlacer(road, placed[i], marks)

    for (const { at, facing } of stops) place(at - facing * toPoints(GROUND.stop), facing, 0, 'stop', 'official')
    for (const crossing of crossings.filter((at) => !isLit(i, at))) {
      for (const facing of [1, -1]) {
        if (stops.some((s) => s.facing === facing && (crossing - s.at) * facing > -5 && Math.abs(crossing - s.at) < toPoints(GROUND.crossing.first))) continue
        for (const away of [GROUND.crossing.first, GROUND.crossing.first + GROUND.crossing.apart]) {
          const at = crossing - facing * toPoints(away)
          for (let lane = 0; lane < lanesOf(road, at, facing); lane++) place(at, facing, lane, 'crossing-ahead', 'official')
        }
      }
    }
    for (const { at, facing, turns, isOfficial } of listTurns(roads, i, isLit)) {
      const count = lanesOf(road, at, facing)
      const stop = stops.find((s) => s.facing === facing && Math.abs(s.at - at) * POINT_SPACING < 15)
      const from = stop ? stop.at - facing * toPoints(GROUND.stop + groundMark('stop').length + ROOM) : at
      for (let lane = 0; lane < count; lane++) {
        // The left lane turns left, the right one turns right, all of them go straight on.
        const own = [...turns].filter((t) => (t === 'l' ? lane === 0 : t === 'r' ? lane === count - 1 : true)).join('')
        if (!own) continue
        place(from, facing, lane, `arrow-${own}`, isOfficial ? 'official' : 'deduced')
        place(from - facing * toPoints(GROUND.arrow.apart), facing, lane, `ahead-${own}`, isOfficial ? 'official' : 'deduced')
      }
    }
    for (const { from, to } of road.melody ?? []) {
      place(from + toPoints(groundMark('melody').length), 1, 0, 'melody', 'mapped')
      place(to - toPoints(groundMark('melody').length), -1, 0, 'melody', 'mapped')
    }
    for (const { value, from, to } of runsOf(limits)) {
      if (value === null || (to - from) * POINT_SPACING < GROUND.limit.after * 2) continue
      for (const facing of [1, -1]) {
        for (let away = GROUND.limit.after; away < (to - from) * POINT_SPACING; away += GROUND.limit.every) {
          const at = facing > 0 ? from + toPoints(away) : to - toPoints(away)
          // Not where something else is painted: a little further.
          for (let step = 0; step < 8; step++) if (place(at + facing * step * 10, facing, 0, `limit-${value}`, 'official', 2)) break
        }
      }
    }
    for (const { from, to } of findBends(road.line, HAIRPIN)) {
      for (const [start, facing] of [[from, 1], [to, -1]]) {
        const length = groundMark('slow').length
        for (let k = 0; k < GROUND.slow.count; k++) place(start - facing * toPoints(GROUND.slow.before + k * length), facing, 0, 'slow', 'deduced', 2, 0)
      }
    }
    for (const { at, facing, kind } of listBendPaint(road)) {
      for (let lane = 0; lane < lanesOf(road, at, facing); lane++) place(at, facing, lane, kind, 'deduced', 2, 0)
    }
    for (const { at, kind } of listCrosses(roads, i)) place(at + 1, 1, null, kind, 'deduced')
    return marks.sort((a, b) => a.at - b.at)
  })
}

/** Lines across the lane where cars come fast to a hairpin, and red bands down the long steep ones. */
function listBendPaint({ line }) {
  const bends = findBends(line, HAIRPIN)
  const found = []
  bends.forEach(({ from, to }, k) => {
    for (const facing of [1, -1]) {
      const [start, end] = facing > 0 ? [from, to] : [to, from]
      const previous = facing > 0 ? bends[k - 1]?.to : bends[k + 1]?.from
      if (previous === undefined || Math.abs(start - previous) * POINT_SPACING >= GROUND.bars.after) {
        let away = GROUND.bars.before
        for (const gap of [0, ...GROUND.bars.gaps]) found.push({ at: start - facing * toPoints((away += gap)), facing, kind: 'bar' })
      }
      const length = (to - from) * POINT_SPACING
      if (length < GROUND.grip.shortest || (line[start].y - line[end].y) / length < GROUND.grip.slope) continue
      for (let along = groundMark('grip').length - GROUND.grip.before; along <= length; along += GROUND.grip.every) {
        found.push({ at: start + facing * toPoints(along), facing, kind: 'grip' })
      }
    }
  })
  return found
}

/** Lanes of those who go this way. */
function lanesOf({ lanes, lanesAhead }, at, facing) {
  if (!lanes[at]) return 0
  if (lanes[at] === 1) return 1
  const ahead = lanesAhead[at] ?? lanes[at]
  return facing > 0 ? ahead : lanes[at] - ahead
}

/** Adds a mark where there is room for it: nothing painted, no other road, enough lanes. Tells whether it did. */
function createPlacer(road, { crossings, stops }, marks) {
  const { line, under, carriageways, lanes } = road
  return (at, facing, lane, kind, reason, leastLanes = 1, room = ROOM) => {
    const { length, width } = groundMark(kind)
    const [from, to] = [at, at - facing * toPoints(length)].sort((a, b) => a - b)
    if (from < 1 || to > line.length - 2 || lanes[at] < leastLanes) return false
    if (lane !== null && (lanesOf(road, at, facing) <= lane || lanesOf(road, to, facing) <= lane || lanesOf(road, from, facing) <= lane)) return false
    const free = lane === null ? carriageways[at] : carriageways[at] / Math.max(2, lanes[at])
    if (width > free) return false
    const meets = (a, b, margin) => from < b + margin && to > a - margin
    if (under.some((u) => meets(u.from, u.to, 0))) return false
    if (crossings.some((c) => meets(c - 2, c + 2, 1)) || stops.some((s) => meets(s.at, s.at, 0.5))) return false
    if (marks.some((m) => (m.lane === null || lane === null || (m.facing === facing && m.lane === lane)) && meets(m.from, m.to, room))) return false
    // Where the car is read by the game, `from` and `to` are not needed.
    marks.push(Object.defineProperties({ at, facing, lane, kind, reason }, { from: { value: from }, to: { value: to } }))
    return true
  }
}

/** The links of a road, one per junction and per other road. */
function junctionsOf({ links }) {
  const found = []
  for (const link of links) {
    if (!found.some((l) => l.road === link.road && Math.abs(l.at - link.at) * POINT_SPACING < SAME_JUNCTION && Math.abs(l.index - link.index) * POINT_SPACING < SAME_JUNCTION)) found.push(link)
  }
  return found
}

/** Which ways a car can go at the junctions of a road: { at, facing, turns, isOfficial }, `turns` among s, l and r. */
export function listTurns(roads, i, isLit = () => false) {
  const { line, halfWidths, lanes } = roads[i]
  const look = toPoints(LOOK)
  const heading = (points, from, step) => {
    const [a, b] = [points[from], points[from + step]]
    return a && b ? Math.atan2(b.z - a.z, b.x - a.x) : null
  }
  return junctionsOf(roads[i]).flatMap(({ at, road, index }) => {
    const other = roads[road]
    const isOfficial = isLit(i, at)
    if (!isOfficial && (lanes[at] < 2 || other.lanes[index] < 2)) return []
    return [1, -1].flatMap((facing) => {
      const own = heading(line, at - facing * look, facing * look)
      if (own === null) return []
      const ways = [heading(line, at, facing * look), heading(other.line, index, look), heading(other.line, index, -look)]
      const turns = new Set(ways.filter((way) => way !== null).flatMap((way) => {
        const turn = Math.atan2(Math.sin(way - own), Math.cos(way - own)) // x east, z south: positive turns right
        return Math.abs(turn) > BACK ? [] : Math.abs(turn) < TURNED ? ['s'] : [turn > 0 ? 'r' : 'l']
      }))
      if (turns.size < 2) return []
      const edge = toPoints(other.halfWidths[index] + halfWidths[at] + GROUND.arrow.before)
      return [{ at: at - facing * edge, facing, turns: ['s', 'l', 'r'].filter((t) => turns.has(t)).join(''), isOfficial }]
    })
  })
}

/** Where streets without a centre line meet, painted once, on the one that goes through. */
function listCrosses(roads, i) {
  const { line, lanes } = roads[i]
  const goesThrough = (points, at) => at * POINT_SPACING > LOOK && (points.length - 1 - at) * POINT_SPACING > LOOK
  return junctionsOf(roads[i]).flatMap(({ at, road, index }) => {
    const other = roads[road]
    if (road === i || lanes[at] > 1 || other.lanes[index] > 1 || !goesThrough(line, at)) return []
    if (goesThrough(other.line, index)) return i < road ? [{ at, kind: 'cross' }] : []
    const far = other.line[index < other.line.length / 2 ? toPoints(LOOK) : other.line.length - 1 - toPoints(LOOK)]
    const [a, b] = [line[at - 1], line[at + 1]]
    const isRight = (b.x - a.x) * (far.z - a.z) - (b.z - a.z) * (far.x - a.x) > 0
    return [{ at, kind: isRight ? 'cross-r' : 'cross-l' }]
  })
}

// Traffic rules beside the road: official ones where the police publishes them, then bend warnings from the shape of the road.
import { pavedEdges, POINT_SPACING, roadEdges } from '../../src/game/track.ts'
import { signedCurvature } from './rails.mjs'
import { runsOf } from './road.mjs'

const CELL = 16
const ON_ROAD = 12 // furthest an official line can be from the middle of its road
const LINE_STEP = 5
const LINE_GAP = 60 // hole in an official line that is only a lack of precision
const SHORTEST_RULE = 40 // a shorter stretch is another road, crossing this one
const STOP_REACH = 25 // furthest a stop can be from its junction
const CROSSING_APART = 8 // from the middle of a junction, or from another crossing
const BEFORE_CROSSING = 4 // from the middle of a crossing to the stop line in front of it

const LIMIT_EVERY = 500
const LEGAL_LIMIT = 60 // where nothing is written
const OPEN_ROAD = 40 // slower than that, a town: no bend warnings
const BEND = 1 / 60
export const HAIRPIN = 1 / 25
const SHORTEST_BEND = 8
const SAME_BENDS = 80 // closer than that, one sign warns of several bends
const WARNING = 50 // metres before the bend
const CHEVRON_EVERY = 8

const POLE = 0.4 // metres beyond the paved strip
const POLE_MARGIN = 0.2 // and from the edge of any road
const ROOM = 2 // metres from the corner of a junction or from a car park: room to turn
const POLES_APART = 3
const PARKING_AHEAD = 8 // metres from the sign to the entrance
const NO_PARKING_EVERY = 300
const BUS_REACH = 15 // furthest a bus stop can be from its road
const SAME_STOP = 30

/** Reads the road points of every road around a spot. */
function createCells(roads) {
  const cells = new Map()
  roads.forEach(({ line }, road) =>
    line.forEach((p, index) => {
      const key = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`
      if (!cells.has(key)) cells.set(key, [])
      cells.get(key).push({ road, index, p })
    }),
  )
  return ({ x, z }) =>
    [-1, 0, 1].flatMap((dx) => [-1, 0, 1].flatMap((dz) => cells.get(`${Math.floor(x / CELL) + dx},${Math.floor(z / CELL) + dz}`) ?? []))
}

/** Finds the closest road point of any road. */
export function createFinder(roads) {
  const around = createCells(roads)
  return (spot, reach) => {
    let best = null
    for (const { road, index, p } of around(spot)) {
      const gap = Math.hypot(p.x - spot.x, p.z - spot.z)
      if (gap <= reach && !(best && best.gap <= gap)) best = { road, index, gap }
    }
    return best
  }
}

/** Tells whether a spot is on a road, or too close to its edge for a pole. */
function createRoadTest(roads) {
  const around = createCells(roads)
  const edges = roads.map(roadEdges)
  return (spot) =>
    around(spot).some(({ road, index, p }) => {
      const next = roads[road].line[index + 1]
      if (!next) return false
      const [dx, dz] = [next.x - p.x, next.z - p.z]
      const t = Math.min(1, Math.max(0, ((spot.x - p.x) * dx + (spot.z - p.z) * dz) / (dx * dx + dz * dz)))
      const [x, z] = [spot.x - p.x - t * dx, spot.z - p.z - t * dz]
      const edge = edges[road][z * dx - x * dz < 0 ? 'left' : 'right']
      return Math.hypot(x, z) < Math.max(edge[index], edge[index + 1]) + POLE_MARGIN
    })
}

/** Writes `value` on the road points that an official line follows. `layers` has one list per road. */
function follow(line, value, layers, find) {
  const hits = new Map()
  line.slice(1).forEach((to, k) => {
    const from = line[k]
    const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / LINE_STEP))
    for (let n = 0; n <= steps; n++) {
      const spot = { x: from.x + ((to.x - from.x) * n) / steps, z: from.z + ((to.z - from.z) * n) / steps }
      const hit = find(spot, ON_ROAD)
      if (hit) hits.set(hit.road, [...(hits.get(hit.road) ?? []), hit.index])
    }
  })
  for (const [road, indices] of hits) {
    indices.sort((a, b) => a - b)
    let from = 0
    indices.forEach((index, k) => {
      if (indices[k + 1] - index <= LINE_GAP / POINT_SPACING) return
      if ((index - indices[from]) * POINT_SPACING >= SHORTEST_RULE) layers[road].fill(value, indices[from], index + 1)
      from = k + 1
    })
  }
}

/** Gives a short hole the value before it. */
function closeGaps(values) {
  for (const { value, from, to } of runsOf(values)) {
    if (value === null && from > 0 && to < values.length - 1 && (to - from) * POINT_SPACING < LINE_GAP) values.fill(values[from - 1], from, to + 1)
  }
  return values
}

/**
 * Official rules on each road: `limits` (km/h at each point, null when nothing is written), `noOvertaking` and `noParking` (stretches),
 * `stops` ({ at, facing }) and `crossings` (points). `rules` comes from the country's source, in metres.
 */
export function placeRules(roads, rules) {
  const find = createFinder(roads)
  const limits = roads.map(({ line }) => line.map(() => null))
  const solid = roads.map(({ line }) => line.map(() => null))
  for (const { line, limit } of rules.limits) follow(line, limit, limits, find)
  for (const line of rules.noOvertaking) follow(line, true, solid, find)
  const forbidden = roads.map(({ line }) => line.map(() => null))
  for (const line of rules.noParking ?? []) follow(line, true, forbidden, find)
  const stretches = (values) => runsOf(closeGaps(values)).filter(({ value }) => value).map(({ from, to }) => ({ from, to }))

  const placed = roads.map((road, i) => ({
    limits: closeGaps(limits[i]),
    noOvertaking: stretches(solid[i]),
    noParking: stretches(forbidden[i]),
    stops: [],
    crossings: [],
  }))
  const junctions = roads.map(({ links, junctions: known }, road) => [
    ...new Set([...links.map(({ at }) => at), ...known.map((p) => find(p, CROSSING_APART)).filter((hit) => hit?.road === road).map(({ index }) => index)]),
  ])
  /** On the lanes themselves: beside them, the rule is for a side road. */
  const onLanes = (spot) => {
    const hit = find(spot, CELL)
    if (!hit) return null
    const { halfWidths, under } = roads[hit.road]
    const isUnder = under.some(({ from, to }) => hit.index >= from && hit.index <= to)
    return hit.gap <= halfWidths[hit.index] + 0.5 && !isUnder ? hit : null
  }

  for (const { place, from } of rules.stops) {
    const hit = onLanes(place)
    if (!hit) continue
    const { line } = roads[hit.road]
    const at = hit.index
    const ahead = junctions[hit.road].filter((j) => Math.abs(j - at) >= 2).sort((a, b) => Math.abs(a - at) - Math.abs(b - at))[0]
    const [a, b] = [line[Math.max(0, at - 1)], line[Math.min(line.length - 1, at + 1)]]
    const known = from ? Math.sign((place.x - from.x) * (b.x - a.x) + (place.z - from.z) * (b.z - a.z)) : 0
    const guessed = Math.abs(ahead - at) * POINT_SPACING <= STOP_REACH ? Math.sign(ahead - at) : 0
    if (known || guessed) placed[hit.road].stops.push({ at, facing: known || guessed })
  }

  for (const spot of rules.crossings) {
    const hit = onLanes(spot)
    if (!hit) continue
    const { crossings } = placed[hit.road]
    const { line, mouths } = roads[hit.road]
    // Some are given at the middle of their junction: they are painted just before it.
    const isFree = (i) =>
      i >= 4 && i < line.length - 4 &&
      !mouths.some(({ from, to }) => i >= from - 3 && i <= to + 3) &&
      !crossings.some((other) => Math.abs(other - i) < CROSSING_APART)
    const at = Array.from({ length: 20 }, (_, k) => [hit.index - k, hit.index + k]).flat().find(isFree)
    if (at !== undefined) crossings.push(at)
  }
  for (const { crossings, stops } of placed) {
    crossings.sort((a, b) => a - b)
    // Cars stop before the people who cross, not on them.
    for (const stop of stops) {
      const crossing = crossings.find((at) => Math.abs(at - stop.at) * POINT_SPACING < BEFORE_CROSSING)
      if (crossing !== undefined) stop.at = Math.max(0, crossing - (stop.facing * BEFORE_CROSSING) / POINT_SPACING)
    }
  }
  return placed
}

/** Bends as { from, to, turn }: 1 turns right, -1 left. */
export function findBends(line, tightness) {
  const turns = line.map((_, i) => {
    const curvature = signedCurvature(line, i)
    return Math.abs(curvature) > tightness ? Math.sign(curvature) : 0
  })
  return runsOf(turns).filter(({ value, from, to }) => value && (to - from) * POINT_SPACING >= SHORTEST_BEND).map(({ value, from, to }) => ({ from, to, turn: value }))
}

const sideName = (turn) => (turn < 0 ? 'left' : 'right')

/** The signs that a road should have, before looking for room: { at, side, facing, kind, reason }. */
export function listSigns({ line }, { limits, stops }) {
  const signs = []
  /** Traffic keeps left. `facing` is 1 for the cars going from start to end. */
  const add = (at, facing, kind, reason, side = -facing) => {
    if (at >= 0 && at < line.length) signs.push({ at, side, facing, kind, reason })
  }
  for (const { at, facing } of stops) add(at, facing, 'stop', 'official')
  for (const { value, from, to } of runsOf(limits)) {
    if (value === null) continue
    const every = LIMIT_EVERY / POINT_SPACING
    for (let at = from; at === from || at < to - every / 2; at += every) add(at, 1, `limit-${value}`, 'official')
    for (let at = to; at === to || at > from + every / 2; at -= every) add(at, -1, `limit-${value}`, 'official')
  }

  const isOpen = ({ from }) => (limits[from] ?? LEGAL_LIMIT) >= OPEN_ROAD
  const groups = []
  for (const bend of findBends(line, BEND).filter(isOpen)) {
    const last = groups.at(-1)
    if (last && (bend.from - last.at(-1).to) * POINT_SPACING < SAME_BENDS) last.push(bend)
    else groups.push([bend])
  }
  for (const bends of groups) {
    const kind = bends.length > 2 ? 'winding' : bends.length > 1 && bends[0].turn !== bends[1].turn ? 'double-bend' : 'bend'
    add(bends[0].from - WARNING / POINT_SPACING, 1, `${kind}-${sideName(bends[0].turn)}`, 'bend')
    add(bends.at(-1).to + WARNING / POINT_SPACING, -1, `${kind}-${sideName(-bends.at(-1).turn)}`, 'bend')
  }
  // Boards on the outside of a hairpin: the first half for the cars of one direction, the second for the others.
  for (const { from, to, turn } of findBends(line, HAIRPIN).filter(isOpen)) {
    for (let at = from; at <= to; at += CHEVRON_EVERY / POINT_SPACING) {
      const facing = at < (from + to) / 2 ? 1 : -1
      add(at, facing, `chevron-${sideName(turn * facing)}`, 'bend', -turn)
    }
  }
  return signs
}

/** Signs of what is beside the roads: car parks, bus stops, and where parking is forbidden. One list per road. */
export function listRoadsideSigns(roads, placed, parkings, stops) {
  const signs = roads.map(() => [])
  const find = createFinder(roads)
  const findSide = (spot, reach) => {
    const hit = find(spot, reach)
    if (!hit) return null
    const { line, rights } = roads[hit.road]
    const [p, right] = [line[hit.index], rights[hit.index]]
    return { ...hit, side: (spot.x - p.x) * right.x + (spot.z - p.z) * right.z < 0 ? -1 : 1 }
  }
  // For the cars of the closest lane, which keep left.
  for (const { ways, access, outline, stalls } of parkings) {
    const entrance = ways[0] && find(ways[0][0], CELL)
    // Behind the stall, against the side of the car park: never between two rows.
    for (const { x, y, z, angle, length, isInner, isDisabled } of entrance ? stalls : []) {
      if (!isDisabled || isInner) continue
      const behind = length / 2 + 0.1
      const at = [x - Math.cos(angle) * behind, y, z - Math.sin(angle) * behind]
      signs[entrance.road].push({ at: entrance.index, side: -1, facing: 1, kind: 'disabled', reason: 'deduced', place: { at, angle } })
    }
    for (const way of ways) {
      const hit = find(way[0], CELL)
      if (!hit) continue
      const side = findSide({ x: (way[1].x + way.at(-1).x) / 2, z: (way[1].z + way.at(-1).z) / 2 }, CELL * 2)?.side ?? findSide(outline[0], CELL * 2)?.side ?? -1
      signs[hit.road].push({ at: hit.index + side * (PARKING_AHEAD / POINT_SPACING), side, facing: -side, kind: 'parking', reason: access === 'deduced' ? 'deduced' : 'mapped' })
    }
  }
  const known = []
  for (const stop of stops) {
    const hit = findSide(stop, BUS_REACH)
    if (!hit || known.some((k) => k.road === hit.road && k.side === hit.side && Math.abs(k.index - hit.index) * POINT_SPACING < SAME_STOP)) continue
    known.push(hit)
    signs[hit.road].push({ at: hit.index, side: hit.side, facing: -hit.side, kind: 'bus-stop', reason: 'mapped' })
  }
  placed.forEach(({ noParking }, road) => {
    for (const { from, to } of noParking) {
      const every = NO_PARKING_EVERY / POINT_SPACING
      for (let at = from; at === from || at < to - every / 2; at += every) signs[road].push({ at, side: -1, facing: 1, kind: 'no-parking', reason: 'official' })
      for (let at = to; at === to || at > from + every / 2; at -= every) signs[road].push({ at, side: 1, facing: -1, kind: 'no-parking', reason: 'official' })
    }
  })
  return signs
}

/**
 * Keeps poles off every road and paved spot, out of the buildings and away from each other.
 * Returns `place(road, at, side)`: the closest free point along that side, or null.
 */
export function createPolePlacer(roads, isBuilt, isPaved = () => false) {
  const isOnRoad = createRoadTest(roads)
  const poles = []
  const edges = roads.map(pavedEdges)
  return (road, at, side, reach = 12) => {
    const { line, rights, mouths, under, tunnels } = roads[road]
    const covers = (stretches, i) => stretches.some(({ from, to }) => i >= from && i <= to)
    const tries = Array.from({ length: Math.floor(reach / 2) + 1 }, (_, k) => (k ? [at - 2 * k, at + 2 * k] : [at])).flat()
    for (const i of tries) {
      if (i < 0 || i >= line.length || covers(under, i) || covers(tunnels, i) || covers(mouths.filter((m) => m.side === side), i)) continue
      const offset = side * (edges[road][side < 0 ? 'left' : 'right'][i] + POLE)
      const spot = { x: line[i].x + rights[i].x * offset, z: line[i].z + rights[i].z * offset }
      if (isOnRoad(spot) || isPaved(spot.x, spot.z, ROOM) || isBuilt(spot.x, spot.z)) continue
      if (poles.some((p) => Math.hypot(p.x - spot.x, p.z - spot.z) < POLES_APART)) continue
      poles.push(spot)
      return i
    }
    return null
  }
}

// Turns the rough route into a measured road: centre, height, width and crossfall at every point.
import { Line3, Vector3 } from 'three'
import { bendWidening } from '../../src/game/roadStandards.ts'
import { POINT_SPACING, roadEdges, SHOULDER } from '../../src/game/track.ts'
import { findBridges } from './bridges.mjs'
import { fairLine } from './fairing.mjs'
import { bridge, curvatures, drawRoute, easeTightBends, median, medianFilter, resample, rightsOf, smooth, signedCurvatures } from './geometry.mjs'
import { countLanes, layLanes, officialLanes, smoothEdges } from './lanes.mjs'
import { findRails } from './rails.mjs'
import { findShifts } from './strip.mjs'

// Plausible sizes per lane count, against misreads.
const pavedWidth = (lanes) => ({ 1: [3, 6.5], 2: [7, 11] })[lanes] ?? [3 * lanes + 0.5, 3.5 * lanes + 3.5]
const officialWidth = (lanes) => [lanes === 1 ? 2.8 : 5, 3.5 * lanes + 13]
const edgeReach = (lanes) => 1.75 * lanes + 10 // furthest an edge can be from the centre line
const ASIDE = 3 // furthest the map can draw a road beside its real place
const EDGE_STEP = 0.2 // height gap (m) that marks the edge of the paved strip in the lidar
const MAX_BANK = 0.1
const USUAL_BANK = 0.06 // the most in a country where it snows (Japanese Road Structure Ordinance)
const FULL_BANK = 60 // metres of radius of the bends that have it all
// Tighter than this, the inner edge of the road would fold over itself.
const minRadius = (lanes) => Math.max(6.5, 1.75 * lanes + 1)
const BAY_WIDTH = 1.8 // extra width on one side from which a car can stop there
const BAY_LENGTH = 10
const JUNCTION_REACH = 12 // the edge flares out this far around a junction
const LIDAR_REACH = 150 // the lidar sees an edge to about 1 m: only its usual width counts
const GAP_REACH = 15 // a gap shorter than this along the road is a bridge
const GAP_DEPTH = 0.7
const CLIFF = 0.3 // rise per metre: steeper than any street
const FALSE_LENGTH = 60 // metres between two cliffs
const MAX_SLOPE = 0.25 // the steepest streets
const STEP = 0.5 // metres off the survey: the height is a guess
const HEIGHT_SIGMA = 5 // smoothing of the road profile
const COARSE_SIGMA = 15 // the same where the lidar points are far apart: shorter bumps are their noise, not the road
const SWING = 0.4 // metres: the measures are not surer than that, a smaller swing of the road is their noise
const JOINT = 25 // least length over which the end of a road is brought to the one it meets

const STREAM_REACH = 3
const STREAM_GAP_DEPTH = 0.15 // where the map shows a stream crossing, a smaller dip is enough
const SIDEWALK_WIDTH = [0.4, 6]
const SIDEWALK_LENGTH = 6

const UNKNOWN = { width: NaN, offset: NaN, sides: [NaN, NaN] }

/** Where the segments cut a line drawn across the road, in metres to the right of `p`. */
function crossings(p, r, segments, reach) {
  const found = []
  for (const [a, b] of segments) {
    if (Math.min(a.x, b.x) > p.x + reach || Math.max(a.x, b.x) < p.x - reach) continue
    const ex = b.x - a.x
    const ez = b.z - a.z
    const cross = r.x * ez - r.z * ex
    if (Math.abs(cross) < 1e-9) continue
    const across = ((a.x - p.x) * ez - (a.z - p.z) * ex) / cross
    const along = ((a.x - p.x) * r.z - (a.z - p.z) * r.x) / cross
    if (along >= 0 && along <= 1 && Math.abs(across) <= reach) found.push(across)
  }
  return found
}

/**
 * Distance to the nearest edge on each side, reading straight across the road.
 * Where the road was moved away from the map, `shifts` tells by how much: the edges move with it.
 */
function measureEdges(line, rights, edges, segments, shifts) {
  return line.map((point, i) => {
    const p = shifts ? point.clone().addScaledVector(rights[i], -shifts[i]) : point
    if (segments[i].tunnel) return UNKNOWN // edges drawn there belong to the surface
    const [narrowest, widest] = officialWidth(segments[i].lanes ?? 1)
    const found = crossings(p, rights[i], edges, edgeReach(segments[i].lanes ?? 1))
    // Usually between the two edges. OpenStreetMap can also be drawn just beside the road: the closest pair, then.
    const outside = ([left, right]) => Math.max(0, left, -right)
    const pair = found
      .sort((a, b) => a - b)
      .slice(1)
      .map((right, k) => [found[k], right])
      .filter(([left, right]) => right - left >= narrowest && right - left <= widest && outside([left, right]) < ASIDE)
      .sort((a, b) => outside(a) - outside(b))[0]
    if (!pair) return UNKNOWN
    const [left, right] = pair
    const width = right - left
    return { width, offset: (left + right) / 2, sides: [-left, right] }
  })
}

/**
 * Same for the lanes alone, which stop at the kerb of a sidewalk. `kerbs` tells on which sides there is one.
 * Where the map has a kerb and nothing else, the lanes are as wide as further along the road.
 */
function measureLanes(line, rights, official, segments, shifts) {
  const measured = measureEdges(line, rights, [...official.edges, ...official.kerbs], segments, shifts)
  const usual = bridge(measured.map((m) => m.width))
  const kerbLines = measureKerbs(line, rights, official.kerbs, segments, shifts)
  return measured.map((m, i) => {
    const across = kerbLines[i]
    if (Number.isFinite(m.width)) return { ...m, kerbs: [-1, 1].map((side, k) => across.some((a) => Math.abs(side * a - m.sides[k]) < 0.05)) }
    if (across.length !== 1 || !Number.isFinite(usual[i])) return { ...m, kerbs: [false, false] }
    const [kerb] = across
    const offset = kerb - (Math.sign(kerb) * usual[i]) / 2
    return { width: usual[i], offset, sides: [usual[i] / 2 - offset, usual[i] / 2 + offset], kerbs: [kerb < 0, kerb > 0] }
  })
}

const measureKerbs = (line, rights, kerbs, segments, shifts) =>
  line.map((point, i) => {
    const p = shifts ? point.clone().addScaledVector(rights[i], -shifts[i]) : point
    return segments[i].tunnel ? [] : crossings(p, rights[i], kerbs, edgeReach(segments[i].lanes ?? 1))
  })

export const nearestIndex = (line, point) =>
  line.reduce((best, p, i) => {
    const gap = (p.x - point.x) ** 2 + (p.z - point.z) ** 2
    return gap < best.gap ? { gap, i } : best
  }, { gap: Infinity, i: 0 }).i

/** Same, looking only around an index already close to the answer. */
const nearestAround = (line, point, index, reach = 60) => {
  const from = Math.max(0, index - reach)
  return from + nearestIndex(line.slice(from, index + reach + 1), point)
}

/** Stretches of equal values, as { from, to, value }. */
export function runsOf(values) {
  const runs = []
  values.forEach((value, i) => {
    if (i && runs.at(-1).value === value) runs.at(-1).to = i
    else runs.push({ from: i, to: i, value })
  })
  return runs
}

/** Points where a building stands right beside the road, on each side. */
function findWalls(line, rights, edges, isBuilt) {
  const beside = (side, sign) =>
    line.map((p, i) => [0.5, 1.5, 2.5, 3.5].some((d) => {
      const across = sign * (edges[side][i] + d)
      return isBuilt(p.x + rights[i].x * across, p.z + rights[i].z * across)
    }))
  return { left: beside('left', -1), right: beside('right', 1) }
}

/** The OpenStreetMap segment closest to each point: its lanes and tunnel. */
function closestSegments(line, nodes, route) {
  return line.map((point) => {
    let best = Infinity
    let segment = route[1]
    for (let i = 1; i < nodes.length; i++) {
      const gap = new Line3(nodes[i - 1], nodes[i]).closestPointToPoint(point, true, new Vector3()).distanceTo(point)
      if (gap < best) [best, segment] = [gap, route[i]]
    }
    return segment
  })
}

/** Runs of points inside a tunnel, as indexes into the road. */
function findTunnels(segments) {
  const tunnels = []
  segments.forEach(({ tunnel }, i) => {
    if (!tunnel) return
    const last = tunnels.at(-1)
    if (last?.to === i - 1) {
      last.to = i
      last.clearance = Math.min(last.clearance, tunnel.clearance)
    } else {
      tunnels.push({ from: i, to: i, clearance: tunnel.clearance })
    }
  })
  return tunnels.filter(({ from, to }) => to > from)
}

/** Points where the road is wider than around, beyond what a bend explains. */
function findWideSpots(widths, curvature, lanes) {
  const usual = medianFilter(widths, 75 / POINT_SPACING)
  const wide = widths.map((width, i) => width - usual[i] > lanes[i] * bendWidening(curvature[i]) + BAY_WIDTH)
  const taper = 6 / POINT_SPACING
  return wide.map((_, i) => wide.slice(Math.max(0, i - taper), i + taper + 1).some(Boolean))
}

/** Points where another road joins, with the whole wide spot around: its mouth is not a place to stop. */
function findJunctions(line, junctions, wide) {
  const near = line.map((p) => junctions.some((junction) => Math.hypot(junction.x - p.x, junction.z - p.z) < JUNCTION_REACH))
  for (let i = 1; i < near.length; i++) near[i] ||= wide[i] && near[i - 1]
  for (let i = near.length - 2; i >= 0; i--) near[i] ||= wide[i] && near[i + 1]
  return near
}

/** Paved strips beside the lanes, long and wide enough to stop on. `half` is the road without them. */
function findBays({ line, rights, curvature, half, official, wide, isJunction, stops }) {
  const bays = []
  for (const side of [-1, 1]) {
    const extra = medianFilter(
      official.map(({ sides }, i) => (wide[i] && !isJunction[i] ? (sides[side < 0 ? 0 : 1] || 0) - half[i] : 0)),
      2 / POINT_SPACING,
    )
    for (let from = 0; from < extra.length; from++) {
      if (extra[from] < BAY_WIDTH) continue
      let to = from
      while (extra[to + 1] >= BAY_WIDTH) to++
      if ((to - from) * POINT_SPACING >= BAY_LENGTH) {
        const taper = 9 / POINT_SPACING
        const start = Math.max(0, from - taper)
        const end = Math.min(extra.length - 1, to + taper)
        const widths = extra.slice(start, end + 1).map((width, k) => {
          const i = start + k
          if (i < from || i > to) return 0
          return Math.min(width, Math.max(0, 0.8 / curvature[i] - half[i])) // never past the centre of a bend
        })
        const stop = stops.find((s) =>
          line.slice(start, end + 1).some((p, k) => {
            const right = rights[start + k]
            const across = (s.x - p.x) * right.x + (s.z - p.z) * right.z
            return across * side > 0 && Math.hypot(s.x - p.x, s.z - p.z) < 20
          }),
        )
        bays.push({ from: start, side, kind: stop?.kind ?? 'lay-by', widths: smooth(widths, 3 / POINT_SPACING) })
      }
      from = to
    }
  }
  return bays.sort((a, b) => a.from - b.from)
}

/** Sidewalks: between the kerb that ends the lanes and the outer edge of the road. Same shape as the bays. */
function findSidewalks(inner, outer) {
  return [-1, 1].flatMap((side) => {
    const k = side < 0 ? 0 : 1
    // No outer edge on the map: as wide as further along.
    const widths = medianFilter(bridge(inner.map((m, i) => (m.kerbs[k] ? outer[i].sides[k] - m.sides[k] : 0))), 4 / POINT_SPACING)
    return runsOf(widths.map((width) => width >= SIDEWALK_WIDTH[0] && width <= SIDEWALK_WIDTH[1]))
      .filter(({ value, from, to }) => value && to - from >= SIDEWALK_LENGTH)
      .map(({ from, to }) => ({ from, side, widths: widths.slice(from, to + 1) }))
  })
}

/** Stretches with an official gutter along the edge. */
function findGutters(line, rights, gutters, edges, shifts) {
  return [-1, 1].flatMap((side) => {
    const edge = edges[side < 0 ? 'left' : 'right']
    const found = line.map((point, i) => {
      const p = point.clone().addScaledVector(rights[i], -shifts[i])
      return crossings(p, rights[i], gutters, edge[i] + 2).some((across) => across * side > edge[i] - 1)
    })
    const near = 4 / POINT_SPACING
    const filled = found.map((_, i) => found.slice(Math.max(0, i - near), i).some(Boolean) && found.slice(i, i + near + 1).some(Boolean))
    return runsOf(filled).filter(({ value }) => value).map(({ from, to }) => ({ from, to, side }))
  })
}

/** Lanes going our way. Where the source is silent, the side that climbs gets the extra lane. */
function countLanesAhead(segments, heights) {
  let start = 0
  return segments.map(({ lanes, lanesAhead }, i) => {
    if (i && segments[i - 1].lanes !== lanes) start = i
    let end = i
    if (lanesAhead !== null) return lanesAhead
    while (segments[end + 1]?.lanes === lanes) end++
    return heights[end] > heights[start] ? Math.ceil(lanes / 2) : Math.floor(lanes / 2)
  })
}

/** Reads the road's height, crossfall and paved width from the lidar, on a line across the road. */
async function crossSection(point, right, lanes, heightAt) {
  const inner = lanes === 1 ? 1.25 : 2.5 // surely on the road
  const at = (d) => heightAt(point.x + right.x * d, point.z + right.z * d)
  const offsets = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5].map((k) => (k * inner) / 5)
  const near = await Promise.all(offsets.map(at))
  // Medians: a wall or a ditch on one side does not count.
  const bank = median(near.flatMap((h, i) => near.slice(i + 1).map((other, k) => (other - h) / (offsets[i + 1 + k] - offsets[i]))))
  const height = median(near.map((h, i) => h - bank * offsets[i]))
  const edge = async (side) => {
    for (let d = inner; d <= Math.max(9, 1.75 * lanes + 3); d += 0.5) {
      if (Math.abs((await at(side * d)) - height - bank * side * d) > EDGE_STEP) return d - 0.25
    }
    return NaN // flat ground: the edge does not show
  }
  return { bank, height, width: (await edge(-1)) + (await edge(1)) }
}

/** Points of the road above a stream of the official map. */
const findStreamCrossings = (line, water) => {
  const parts = water.map(([a, b]) => new Line3(a, b))
  return line.map((p) => {
    const flat = p.clone().setY(0)
    return parts.some((part) => part.closestPointToPoint(flat, true, new Vector3()).distanceTo(flat) < STREAM_REACH)
  })
}

/** Small bridges missing from the map: the lidar profile drops into the stream and comes back at once. */
function findGaps(heights, isOverStream) {
  // Along the slope of the road, with as many points on both sides.
  const usual = heights.map((_, i) => {
    const reach = Math.min(GAP_REACH / POINT_SPACING, i, heights.length - 1 - i)
    if (!reach) return heights[i]
    const slope = median(Array.from({ length: reach }, (_, k) => (heights[i + k + 1] - heights[i - k - 1]) / (2 * k + 2)))
    return median(heights.slice(i - reach, i + reach + 1).map((height, k) => height - slope * (k - reach)))
  })
  const isGap = heights.map((height, i) => usual[i] - height > (isOverStream[i] ? STREAM_GAP_DEPTH : GAP_DEPTH))
  const margin = 3 / POINT_SPACING
  return isGap.map((_, i) => isGap.slice(Math.max(0, i - margin), i + margin + 1).some(Boolean))
}

/**
 * Stretches between two opposite cliffs, up then down or the reverse: no road does that. The survey read a terrace, a roof
 * or a ditch over it. A single step stays: nothing tells which side is wrong.
 */
export function findFalseLevels(heights) {
  const reach = 2 / POINT_SPACING
  const slopes = heights.map((_, i) => {
    const [a, b] = [Math.max(0, i - reach), Math.min(heights.length - 1, i + reach)]
    return (heights[b] - heights[a]) / ((b - a) * POINT_SPACING)
  })
  const cliffs = runsOf(slopes.map((slope) => (Math.abs(slope) > CLIFF ? Math.sign(slope) : 0))).filter(({ value }) => value)
  const isFalse = heights.map(() => false)
  for (let k = 1; k < cliffs.length; k++) {
    const [a, b] = [cliffs[k - 1], cliffs[k]]
    if (a.value === b.value || (b.from - a.to) * POINT_SPACING > FALSE_LENGTH) continue
    isFalse.fill(true, Math.max(0, a.from - reach), b.to + reach + 1)
    k++ // what follows is the road again
  }
  return isFalse
}

/** The closest profile that is nowhere steeper than a street can be: a step is spread evenly on both sides. */
export function limitSlope(heights) {
  const rise = MAX_SLOPE * POINT_SPACING
  const [above, below] = [[...heights], [...heights]]
  for (let i = 1; i < heights.length; i++) {
    above[i] = Math.max(above[i], above[i - 1] - rise)
    below[i] = Math.min(below[i], below[i - 1] + rise)
  }
  for (let i = heights.length - 2; i >= 0; i--) {
    above[i] = Math.max(above[i], above[i + 1] - rise)
    below[i] = Math.min(below[i], below[i + 1] + rise)
  }
  return above.map((height, i) => (height + below[i]) / 2)
}

/** The lidar sees the ravine under a bridge and the hill above a tunnel: draw a straight line instead. */
function spanHidden(values, isHidden) {
  for (let i = 1; i < values.length; i++) {
    if (!isHidden[i] || isHidden[i - 1]) continue
    let end = i
    while (end < values.length - 1 && isHidden[end]) end++
    const from = Math.max(0, i - 2)
    const to = Math.min(values.length - 1, end + 2)
    const [a, b] = [values[from], values[to]]
    for (let j = from + 1; j < to; j++) values[j] = a + ((b - a) * (j - from)) / (to - from)
    i = end
  }
}

/** Metres to move each point to its right to be on a trace, eased in and out at its ends. */
export function findTraceMoves(line, rights, trace) {
  const [from, to] = [nearestIndex(line, trace[0]), nearestIndex(line, trace.at(-1))].sort((a, b) => a - b)
  const parts = trace.slice(1).map((p, i) => new Line3(trace[i], p))
  const spot = new Vector3()
  const moves = line.map((p, i) => {
    if (i < from || i > to) return 0
    let best = null
    for (const part of parts) {
      part.closestPointToPoint(p, true, spot)
      const gap = Math.hypot(spot.x - p.x, spot.z - p.z)
      if (!best || gap < best.gap) best = { gap, move: (spot.x - p.x) * rights[i].x + (spot.z - p.z) * rights[i].z }
    }
    return best.move
  })
  return smooth(moves, 3 / POINT_SPACING)
}

/** Brings the ends of a road onto the lines they meet: [start, finish], null where the road just stops. */
export function meetLines(line, meets) {
  const moved = line.map((p) => p.clone())
  meets.forEach((other, k) => {
    if (!other) return
    const end = line[k ? line.length - 1 : 0]
    const target = other[nearestIndex(other, end)]
    const [dx, dz] = [target.x - end.x, target.z - end.z]
    const length = Math.min(line.length - 1, Math.max(JOINT, 5 * Math.hypot(dx, dz)) / POINT_SPACING)
    for (let d = 0; d < length; d++) {
      const share = (1 + Math.cos((Math.PI * d) / length)) / 2
      const p = moved[k ? line.length - 1 - d : d]
      p.x += dx * share
      p.z += dz * share
    }
  })
  return moved
}

/**
 * `route` and `roadside` come from osm.mjs. `laneFixes` corrects the lanes where OpenStreetMap is wrong,
 * in metres from `origin`, or from the start: [{ from, to, lanes }]. `laneSections` gives official lane widths by road name.
 * `meets` gives the lines that its start and its finish join, as for meetLines.
 * `traces` are stretches of the middle of the road read by hand on the relief, where every map is wrong: lists of [lat, lon].
 */
export async function measureRoad({ label, route, roadside, laneFixes = [], traces = [], meets = [], laneSections, origin = route[0] }, { toMetres, heightAt, isPrecise = async () => true, loadSegments, isBuilt }) {
  const nodes = route.map(toMetres)
  let line = drawRoute(nodes)
  const official = await loadSegments(line)
  const junctions = roadside.junctions.map(toMetres)
  const stops = roadside.stops.map((stop) => Object.assign(toMetres(stop), { kind: stop.kind }))

  // Centre the road between its official edges. Moving the line turns it slightly, hence the second pass.
  for (let pass = 0; pass < 2; pass++) {
    const rights = rightsOf(line)
    const segments = closestSegments(line, nodes, route)
    const read = measureLanes(line, rights, official, segments)
    const wide = findWideSpots(read.map((m) => m.width), curvatures(line), segments.map((s) => s.lanes ?? 1))
    const isJunction = findJunctions(line, junctions, wide)
    // A lay-by or a junction must not pull the centre line to its side: go straight past it.
    const measured = read.map((m, i) => (wide[i] || isJunction[i] ? NaN : m.offset))
    const across = bridge(measured).map((offset) => offset || 0) // no official edges at all: same as below
    const filled = measured.map((_, i) => {
      if (wide[i] || isJunction[i]) return across[i]
      const near = measured.slice(Math.max(0, i - 6), i + 7).filter(Number.isFinite)
      return near.length ? median(near) : 0 // no official edges: keep OpenStreetMap
    })
    const offsets = smooth(filled, 6 / POINT_SPACING)
    line = resample(line.map((p, i) => p.clone().addScaledVector(rights[i], offsets[i])).filter((_, i) => i % 4 === 0))
  }
  const hidden = nodes.flatMap((node, i) => (i > 0 && (route[i].bridge || route[i].tunnel) ? [new Line3(nodes[i - 1], node)] : []))
  const findHidden = (heights) => {
    const gaps = findGaps(heights, findStreamCrossings(line, [...official.banks, ...official.streams]))
    return line.map((p, i) => gaps[i] || hidden.some((part) => part.closestPointToPoint(p, true, new Vector3()).distanceTo(p) < 12))
  }

  // Then move it to the strip seen by the lidar, where the map is off. Again, moving turns the line: two passes.
  const findCoarse = () => Promise.all(line.map(async (p) => !(await isPrecise(p.x, p.z))))
  let shifts = line.map(() => 0)
  const replaceLine = (moved, next, moves) => {
    const scale = (moved.length - 1) / (next.length - 1)
    shifts = next.map((p, i) => moves[nearestAround(moved, p, Math.round(i * scale))])
    line = next
  }
  for (let pass = 0; pass < 2; pass++) {
    const rights = rightsOf(line)
    const segments = closestSegments(line, nodes, route)
    const widths = bridge(medianFilter(measureLanes(line, rights, official, segments, shifts).map((m) => m.width), 10 / POINT_SPACING))
    const halfWidths = segments.map((s, i) => Math.min(widths[i] || Infinity, 3 * (s.lanes ?? 1)) / 2)
    const heights = await Promise.all(line.map((p) => heightAt(p.x, p.z)))
    const moves = await findShifts({ line, rights, halfWidths, isHidden: findHidden(heights), isCoarse: await findCoarse() }, heightAt)
    const moved = line.map((p, i) => p.clone().addScaledVector(rights[i], moves[i]))
    replaceLine(moved, resample(moved.filter((_, i) => i % 4 === 0)), moves.map((move, i) => shifts[i] + move))
  }
  // Two passes again.
  for (const trace of [...traces, ...traces]) {
    const moves = findTraceMoves(line, rightsOf(line), trace.map(([lat, lon]) => toMetres({ lat, lon })))
    const rights = rightsOf(line)
    const moved = line.map((p, i) => p.clone().addScaledVector(rights[i], moves[i]))
    replaceLine(moved, resample(moved.filter((_, i) => i % 2 === 0)), moves.map((move, i) => shifts[i] + move))
  }
  replaceLine(line, easeTightBends(line, minRadius(Math.max(...route.map((p) => p.lanes ?? 1)))), shifts)
  replaceLine(line, resample(fairLine(meetLines(line, meets), SWING).filter((_, i) => i % 2 === 0)), shifts)
  const rights = rightsOf(line)
  const start = nearestIndex(line, toMetres(origin))
  const segments = closestSegments(line, nodes, route).map((segment, i) => {
    const distance = (i - start) * POINT_SPACING
    const fix = laneFixes.find(({ from, to }) => distance >= from && distance < to)
    return fix ? { ...segment, lanes: fix.lanes, lanesAhead: null, isFixed: true } : segment
  })
  const lanes = segments.map((s) => s.lanes ?? 1)
  const isTunnel = segments.map((s) => s.tunnel !== null)
  const measured = measureLanes(line, rights, official, segments, shifts)

  const sections = await Promise.all(line.map((p, i) => crossSection(p, rights[i], lanes[i], heightAt)))
  const rawHeights = sections.map((s) => s.height)
  const isCoarse = await findCoarse()
  const seesGaps = findHidden(rawHeights)
  const overStream = findStreamCrossings(line, [...official.banks, ...official.streams])
  const isKnown = segments.map((s) => s.bridge || s.tunnel !== null)
  // From points far apart, a dip alone is no bridge.
  const isHidden = line.map(() => false)
  for (const { value, from, to } of runsOf(seesGaps)) {
    if (value && [isKnown, overStream, isCoarse.map((coarse) => !coarse)].some((flags) => flags.slice(from, to + 1).some(Boolean))) isHidden.fill(true, from, to + 1)
  }
  spanHidden(rawHeights, isHidden)
  const isFalse = findFalseLevels(rawHeights)
  spanHidden(rawHeights, isFalse)
  const steady = limitSlope(rawHeights)
  steady.forEach((height, i) => (isFalse[i] ||= Math.abs(height - rawHeights[i]) > STEP))
  const [fine, even] = [HEIGHT_SIGMA, COARSE_SIGMA].map((sigma) => smooth(steady, sigma / POINT_SPACING))
  const coarseShare = smooth(isCoarse.map(Number), COARSE_SIGMA / POINT_SPACING)
  const heights = fine.map((height, i) => height + (even[i] - height) * coarseShare[i])

  const onLand = (values) => values.map((value, i) => (isHidden[i] || isFalse[i] ? NaN : value))
  const rawBanks = medianFilter(onLand(sections.map((s) => s.bank)), 8 / POINT_SPACING)
  spanHidden(rawBanks, isTunnel)
  // Seen from too few points, the bank is the one of the hillside: the usual one of such a bend instead.
  signedCurvatures(line).forEach((bend, i) => {
    if (isCoarse[i]) rawBanks[i] = -Math.sign(bend) * USUAL_BANK * Math.min(1, Math.abs(bend) * FULL_BANK)
  })
  const banks = smooth(rawBanks, 8 / POINT_SPACING).map((bank) =>
    Math.min(MAX_BANK, Math.max(-MAX_BANK, bank)),
  )
  const paved = medianFilter(onLand(sections.map((s) => s.width)), LIDAR_REACH / POINT_SPACING).map((width, i) => {
    if (!Number.isFinite(width)) return 3 * lanes[i] + 1.8 // flat ground everywhere: assume an ordinary road
    const [min, max] = pavedWidth(lanes[i])
    return Math.min(max, Math.max(min, width))
  })
  const hasOfficial = measured.map((_, i) =>
    measured.slice(Math.max(0, i - 20), i + 21).some((m) => Number.isFinite(m.width)),
  )
  const curvature = curvatures(line)
  const wide = findWideSpots(measured.map((m) => m.width), curvature, lanes)
  const isJunction = findJunctions(line, junctions, wide)
  const withoutBays = bridge(measured.map((m, i) => (wide[i] || isJunction[i] ? NaN : m.width))).map((w) => w / 2)
  const bays = findBays({ line, rights, curvature, half: withoutBays, official: measured, wide, isJunction, stops })
  const inBay = new Set(bays.flatMap(({ from, widths }) => widths.map((_, k) => from + k)))
  const officialWidths = medianFilter(
    measured.map((m, i) => (inBay.has(i) || isJunction[i] ? withoutBays[i] * 2 : m.width)),
    6 / POINT_SPACING,
  )
  const rawWidths = paved.map((width, i) => (hasOfficial[i] ? officialWidths[i] / 2 : width / 2 - SHOULDER))
  spanHidden(rawWidths, isTunnel) // as wide as the road outside, unless the tunnel's own width is known
  const sharpest = curvatures(line, 3)
  const halfWidths = smoothEdges(smooth(
    rawWidths.map((width, i) => (segments[i].tunnel?.width ? segments[i].tunnel.width / 2 : width)),
    6 / POINT_SPACING,
  ).map((half, i) => Math.min(half, 0.9 / sharpest[i]))) // the inner edge stops short of the centre of the bend

  countLanes(segments.map((s) => s.lanes), halfWidths).forEach((count, i) => {
    if (segments[i].isFixed) return // corrected by hand
    if (segments[i].lanes !== count) segments[i] = { ...segments[i], lanes: count, lanesAhead: count === 2 ? 1 : null }
    lanes[i] = count
  })
  const names = runsOf(segments.map((s) => s.name ?? label))
  const { laneWidths, carriageways } = layLanes({ halfWidths, lanes, curvature, official: officialLanes(names, laneSections) })

  line.forEach((p, i) => (p.y = heights[i]))
  const tunnels = findTunnels(segments)
  const sides = roadEdges({ halfWidths, bays })
  const walls = findWalls(line, rights, sides, isBuilt)
  const sidewalks = findSidewalks(measured, measureEdges(line, rights, official.edges, segments, shifts))
  const isMapped = segments.map((s) => s.bridge)
  const bridges = await findBridges(
    { line, rights, banks, halfWidths, bays, sidewalks },
    runsOf(isHidden).filter(({ value, from }) => value && !isTunnel[from]).map(({ from, to }) => {
      const has = (flags) => flags.slice(from, to + 1).some(Boolean)
      return { from, to, isMapped: has(isMapped), isOverStream: has(overStream) }
    }),
    heightAt,
  )
  const isBridge = line.map((_, i) => isMapped[i] || bridges.some(({ from, to }) => i >= from && i <= to))
  const rails = await findRails(
    { line, rights, tunnels, isJunction, walls, isBridge, edges: sides },
    roadside.rails.map((rail) => rail.map(toMetres)),
    heightAt,
  )
  const offCentre = measured.map((m) => Math.abs(m.offset)).filter(Number.isFinite)
  return {
    names,
    line,
    rights,
    halfWidths,
    banks,
    lanes,
    lanesAhead: countLanesAhead(segments, heights),
    laneWidths,
    carriageways,
    bays,
    rails,
    walls: ['left', 'right'].flatMap((side) =>
      runsOf(walls[side]).filter((run) => run.value).map(({ from, to }) => ({ from, to, side: side === 'left' ? -1 : 1 })),
    ),
    sidewalks,
    melody: runsOf(segments.map((s) => Boolean(s.melody))).filter(({ value }) => value),
    gutters: findGutters(line, rights, official.gutters, sides, shifts),
    tunnels,
    isHidden,
    isGuessed: isFalse,
    isCoarse,
    bridges,
    junctions,
    quality: {
      moved: shifts.filter((shift) => Math.abs(shift) > 1).length,
      officialEdges: hasOfficial.filter(Boolean).length / line.length,
      offCentre: offCentre.length ? median(offCentre) : null,
    },
  }
}

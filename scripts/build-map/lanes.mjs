// Lays the lanes on the measured pavement: the same width all along a section, the shoulder takes the rest.
import { bendWidening, EDGE_SLOPE, LANES, LEAST_SHOULDER, LINE_SLOPE, SINGLE_LANE, TAPER, TWO_LANES_FROM } from '../../src/game/roadStandards.ts'
import { POINT_SPACING } from '../../src/game/track.ts'
import { medianFilter, smooth } from './geometry.mjs'

const SHORTEST_GUESS = 100 // metres: a shorter change in a guessed number of lanes is only noise

const runsOf = (values) => {
  const runs = []
  values.forEach((value, i) => {
    if (i && runs.at(-1).value === value) runs.at(-1).to = i
    else runs.push({ from: i, to: i, value })
  })
  return runs
}

/** Keeps values from growing faster than `slope` per metre, in both directions. They only get smaller. */
export function limitSlope(values, slope) {
  const limited = [...values]
  const step = slope * POINT_SPACING
  for (let i = 1; i < limited.length; i++) limited[i] = Math.min(limited[i], limited[i - 1] + step)
  for (let i = limited.length - 2; i >= 0; i--) limited[i] = Math.min(limited[i], limited[i + 1] + step)
  return limited
}

/** Edges that move gradually. */
export const smoothEdges = (halfWidths) => limitSlope(halfWidths, EDGE_SLOPE)

/** Number of lanes: the known one, or two when the road is wide enough for a centre line. */
export function countLanes(known, halfWidths) {
  const usual = medianFilter(halfWidths, 60 / POINT_SPACING) // not the odd narrow or wide spot
  const lanes = known.map((count, i) => count ?? (2 * usual[i] >= TWO_LANES_FROM ? 2 : 1))
  for (const { from, to } of runsOf(lanes)) {
    if ((to - from + 1) * POINT_SPACING >= SHORTEST_GUESS || known.slice(from, to + 1).some((count) => count !== null)) continue
    const beside = lanes[from - 1] ?? lanes[to + 1]
    if (beside !== undefined) lanes.fill(beside, from, to + 1)
  }
  return startWhereWide(lanes, halfWidths)
}

/** Maps are vague about where an extra lane begins and ends: the pavement tells. */
function startWhereWide(lanes, halfWidths) {
  const settled = [...lanes]
  const fits = (i) => 2 * halfWidths[i] >= lanes[i] * LANES.at(-1).width + 2 * LEAST_SHOULDER
  for (let { from, to, value } of runsOf(lanes)) {
    if (value < 3) continue
    while (from <= to && !fits(from)) settled[from++] = 2
    while (to > from && !fits(to)) settled[to--] = 2
  }
  return settled
}

/** The official width of a lane at each point, or null. `sections`: { name: [{ length, width }] }, from where the name begins. */
export function officialLanes(names, sections = {}) {
  return names.flatMap(({ from, to, value }) =>
    Array.from({ length: to - from + 1 }, (_, k) => {
      let left = k * POINT_SPACING
      for (const { length = Infinity, width } of sections[value] ?? []) {
        if (left < length) return width
        left -= length
      }
      return sections[value]?.at(-1).width ?? null
    }),
  )
}

/** Width of a lane on a section, from the width its pavement usually has. */
function pickLane(usual, count, official) {
  const room = (usual - 2 * LEAST_SHOULDER) / count
  if (count === 1) return Math.min(SINGLE_LANE, room)
  const standard = LANES.find(({ width, shoulder }) => count * width + 2 * shoulder <= usual)?.width ?? LANES.at(-1).width
  return official ? Math.max(LANES.at(-1).width, Math.min(official, room)) : standard
}

/**
 * `laneWidths`: what a lane measures on its section. `carriageways`: metres between the two edge lines, bends and
 * tapers included, never past the pavement.
 */
export function layLanes({ halfWidths, lanes, curvature, official = [] }) {
  const laneWidths = halfWidths.map(() => 0)
  for (const { from, to } of runsOf(lanes.map((count, i) => `${count} ${official[i]}`))) {
    const sorted = halfWidths.slice(from, to + 1).sort((a, b) => a - b)
    const usual = 2 * sorted[Math.floor(sorted.length / 4)] // most of the section is at least this wide
    laneWidths.fill(Math.round(pickLane(usual, lanes[from], official[from]) * 100) / 100, from, to + 1)
  }
  const wanted = spreadEvenly(laneWidths.map((width, i) => width * lanes[i]), TAPER / 2 / POINT_SPACING)
  const wider = smooth(curvature.map((c, i) => lanes[i] * bendWidening(c)), 6 / POINT_SPACING)
  const room = halfWidths.map((half, i) => Math.min(half - LEAST_SHOULDER, (wanted[i] + wider[i]) / 2))
  return { laneWidths, carriageways: limitSlope(room, LINE_SLOPE).map((half) => 2 * half) }
}

/** Mean over a window: a step becomes a straight ramp. */
const spreadEvenly = (values, reach) =>
  values.map((_, i) => {
    const near = values.slice(Math.max(0, i - reach), i + reach + 1)
    return near.reduce((sum, value) => sum + value, 0) / near.length
  })

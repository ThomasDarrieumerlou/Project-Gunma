// The small roads that are not in the game: thin lines on its map, and their first metres where they leave a road of the game.
import { POINT_SPACING, VERGE_STEPS } from '../../src/game/track.ts'
import { thin } from '../../src/worldMap.ts'
import { walk } from './parkings.mjs'

const LENGTH = 70 // metres drawn from the edge of the road: the trees and the bends hide the rest
const SHORTEST = 9
const SETTLE = 25 // metres over which a branch joins the road of the game, which was moved to its measured place
const FURTHEST = 12 // metres between a junction of OpenStreetMap and the road of the game
const ACROSS = 15 // metres to get out of the road: longer, it runs along
const STEEP = 0.4 // rise per metre from the road: more is a bank, the real one enters elsewhere
const LOOK = 9 // metres from the edge where that rise is read
const WIDTHS = { road: 4, track: 2.6, path: 1.4 } // metres, where nobody tells
const LEDGE = 0.6 // metres that a small road may climb or drop at once where it leaves
const DRIVEN = 2 // metres: narrower, only people on foot
const PAVED = /^(asphalt|concrete|paved|paving_stones|sett)/
const ROUGH = /^(unpaved|gravel|fine_gravel|compacted|ground|dirt|earth|grass|pebblestone|sand|wood)/
const FINE = 1.5 // metres by which a line of the map may leave the real one
const BESIDE = 15 // metres from a road of the game: the rest of a way that it follows is drawn

/** Lines for the map, as { kind, points: [[x, z]] }. `driven`: ids of the ways that the game follows. `gapTo(x, z)`: metres to its roads. */
export function listPaths(ways, driven, gapTo, isInside) {
  return ways.flatMap(({ id, kind, points }) => {
    const parts = [[]]
    for (const p of driven.has(id) ? walk(points) : points) {
      if (isInside(p.x, p.z) && !(driven.has(id) && gapTo(p.x, p.z) < BESIDE)) parts.at(-1).push([p.x, 0, p.z])
      else if (parts.at(-1).length) parts.push([])
    }
    return parts.filter((part) => part.length > 1).map((part) => ({ kind, points: thin(part, FINE) }))
  })
}

const surfaceOf = ({ kind, tags }) => {
  if (PAVED.test(tags.surface ?? '')) return 'asphalt'
  if (ROUGH.test(tags.surface ?? '')) return 'gravel'
  return kind === 'road' ? 'asphalt' : 'gravel'
}

/**
 * Where small roads leave those of the game, as { road, at, side, width, surface, points: [[x, z]] }, from the edge outwards.
 * `routeNodes`: OpenStreetMap nodes of the game's roads. `near`: the field of their paved edges. `widthAt(x, z)`: official width, or null.
 */
export function listBranches(ways, { roads, routeNodes, driven, near, widthAt, isPaved, isBuilt, heightOn }) {
  const branches = []
  for (const way of ways) {
    const { id, kind, tags, nodes, points } = way
    if (tags.tunnel || tags.bridge || tags.highway === 'steps') continue
    nodes.forEach((node, i) => {
      if (!routeNodes.has(node)) return
      for (const step of [-1, 1]) {
        const next = nodes[i + step]
        if (next === undefined || (driven.has(id) && routeNodes.has(next))) continue
        const hit = near(points[i].x, points[i].z, FURTHEST)[0]
        if (!hit) continue
        const middle = roads[hit.road].line[hit.index + Math.round(hit.along)]
        const shift = { x: middle.x - points[i].x, z: middle.z - points[i].z }
        if (Math.hypot(shift.x, shift.z) > FURTHEST) continue
        const line = walk(step > 0 ? points.slice(i) : points.slice(0, i + 1).reverse())
          .slice(0, ACROSS + LENGTH)
          .map((p, k) => ({ x: p.x + shift.x * Math.max(0, 1 - k / SETTLE), z: p.z + shift.z * Math.max(0, 1 - k / SETTLE) }))
        const gap = (p) => near(p.x, p.z, 2)[0]?.distance ?? 2
        const start = line.findIndex((p) => gap(p) > 0)
        if (start < 0 || start > ACROSS) continue
        const isBlocked = (p, k) => (k > 4 && gap(p) < 1) || isPaved(p.x, p.z) || isBuilt(p.x, p.z)
        const free = line.slice(start)
        const end = free.findIndex(isBlocked)
        const kept = (end < 0 ? free : free.slice(0, end)).slice(0, LENGTH)
        if (kept.length < SHORTEST) continue
        const edge = near(kept[0].x, kept[0].z, 3)[0]
        if (!edge) continue
        const far = kept[Math.min(LOOK, kept.length - 1)]
        if (Math.abs(heightOn(far.x, far.z) - edge.height) > STEEP * LOOK) continue
        // The grid of the terrain does not know the bank or the wall that starts at the very edge.
        const [at, side] = [edge.index + Math.round(edge.along), edge.lateral < 0 ? -1 : 1]
        const verge = roads[edge.road].verges[side < 0 ? 'left' : 'right'][at]
        if (verge?.some((height, k) => Math.abs(height) > LEDGE + STEEP * VERGE_STEPS[k])) continue
        const width = parseFloat(tags.width) || (kind === 'path' ? null : widthAt(far.x, far.z)) || WIDTHS[kind]
        // Two ways that share their first metres are one road.
        if (branches.some((b) => Math.hypot(b.points[0][0] - kept[0].x, b.points[0][1] - kept[0].z) < 3)) continue
        branches.push({
          road: edge.road, at, side, width, surface: surfaceOf(way),
          points: thin(kept.map((p) => [p.x, 0, p.z]), 0.15),
        })
      }
    })
  }
  return branches
}

/**
 * Opens the guard rails and the edge lines where a small road leaves. Gives the branches that remain: a rail of the map, the railing of a
 * bridge or a rail in front of a footpath are there for real.
 */
export function openRoads(roads, branches) {
  return branches.filter(({ road, at, side, width }) => {
    const data = roads[road]
    const half = Math.ceil((width / 2 + 2) / POINT_SPACING)
    const [from, to] = [Math.max(0, at - half), Math.min(data.line.length - 1, at + half)]
    const crossed = data.rails.filter((rail) => rail.side === side && rail.from <= to && rail.to >= from)
    if (crossed.some(({ reason }) => width < DRIVEN || !['drop', 'bend'].includes(reason))) return false
    if (crossed.length) {
      data.rails = data.rails.flatMap((rail) =>
        crossed.includes(rail) ? [{ ...rail, to: from - 1 }, { ...rail, from: to + 1 }].filter((part) => part.to - part.from >= 4) : [rail])
    }
    if (width >= DRIVEN) data.openLines.push({ from, to, side })
    return true
  })
}

// What stands around the roads: pylons and their cables, torii, waterfalls and rock cliffs.
import { walk } from './parkings.mjs'

const REACH = 850 // metres from a road: further, nothing is drawn
/** Metres of a pylon by the voltage it carries. Usual heights: the map does not tell. */
const PYLONS = [[250_000, 70], [150_000, 50], [60_000, 36], [0, 28]]
const GATE = { width: 3.6, narrowest: 1.8 } // metres between the pillars, where nobody measured
const LINTEL = 1.35 // the lintel, which the map draws, against the space between the pillars
const GATE_ROOM = 0.8 // metres between a pillar and the edge of the road that goes through
const FALL = { step: 2, longest: 90, slope: 0.45, least: 5, width: 3 } // metres, and rise per metre from which water falls
const CLIFF = { every: 7, reach: REACH, gap: 9 } // metres between two rocks, from a road at most, and at least

const direction = (a, b) => Math.atan2(b.z - a.z, b.x - a.x)
const farthest = (points) => points.flatMap((a, i) => points.slice(i + 1).map((b) => ({ a, b, size: Math.hypot(b.x - a.x, b.z - a.z) }))).reduce((p, q) => (q.size > p.size ? q : p), { size: 0 })

/** { pylons: [{ at, angle, height }], spans: [[pylon, pylon]] }. `angle`: of the line that goes through. */
export function placePylons(towers, cables, isInside) {
  const known = new Map(towers.filter(({ x, z }) => isInside(x, z)).map((tower) => [tower.id, tower]))
  const pylons = []
  const ranks = new Map()
  const spans = []
  for (const { nodes, voltage } of cables) {
    const line = nodes.map((node) => known.get(node))
    line.forEach((tower, i) => {
      if (!tower || ranks.has(tower.id)) return
      const [before, after] = [line.slice(0, i).findLast(Boolean) ?? tower, line.slice(i + 1).find(Boolean) ?? tower]
      ranks.set(tower.id, pylons.length)
      pylons.push({ at: [tower.x, tower.z], angle: direction(before, after), height: PYLONS.find(([least]) => voltage >= least)[1] })
    })
    // A tower outside the map ends the cables there: the way between two others goes through no unknown one.
    const kept = line.filter(Boolean)
    kept.slice(1).forEach((tower, i) => spans.push([ranks.get(kept[i].id), ranks.get(tower.id)]))
  }
  return { pylons, spans }
}

/** Torii, as { at, angle, width, isStone }. `angle`: of the way that goes through. `ways` are the paths of the map, `near` the field of the edges of `roads`. */
export function placeGates(gates, ways, roads, near, gapTo) {
  const placed = []
  for (const { points, tags } of gates) {
    const middle = { x: points.reduce((s, p) => s + p.x, 0) / points.length, z: points.reduce((s, p) => s + p.z, 0) / points.length }
    if (gapTo(middle.x, middle.z) > REACH) continue
    const beam = farthest(points)
    let gate = { ...middle, angle: beam.size ? direction(beam.a, beam.b) + Math.PI / 2 : null, width: beam.size > GATE.narrowest ? beam.size / LINTEL : GATE.width }
    const road = near(middle.x, middle.z, 3)[0]
    if (road && road.distance < gate.width / 2) {
      // Over a road of the game: across it, with its pillars outside.
      const { line } = roads[road.road]
      const [a, b] = [line[road.index], line[road.index + 1]]
      gate = { x: a.x, z: a.z, angle: direction(a, b), width: Math.max(gate.width, 2 * (road.edge + GATE_ROOM)) }
    } else if (gate.angle === null) {
      const paths = ways.flatMap(({ points: line }) => line.slice(1).map((b, i) => ({ a: line[i], b })))
      const gap = ({ a, b }) => Math.hypot((a.x + b.x) / 2 - middle.x, (a.z + b.z) / 2 - middle.z) - Math.hypot(b.x - a.x, b.z - a.z) / 2
      const path = paths.reduce((p, q) => (gap(q) < gap(p) ? q : p), paths[0])
      gate.angle = path ? direction(path.a, path.b) : 0
    }
    const { x, z, angle, width } = gate
    if (placed.some((p) => Math.hypot(p.at[0] - x, p.at[1] - z) < 0.5)) continue
    placed.push({ at: [x, z], angle, width, isStone: tags.material === 'stone' })
  }
  return placed
}

/** Waterfalls, as { name, points: [[x, y, z]], width }: from the top, straight down the slope while it is steep. None where the relief shows no drop. */
export async function placeFalls(lines, heightAt) {
  const falls = []
  for (const { points, name = null } of lines) {
    const middle = { x: points.reduce((s, p) => s + p.x, 0) / points.length, z: points.reduce((s, p) => s + p.z, 0) / points.length }
    if (falls.some((f) => f.points.some(([x, , z]) => Math.hypot(x - middle.x, z - middle.z) < 25))) continue
    const ring = async ({ x, z }, radius) => Promise.all(Array.from({ length: 16 }, async (_, k) => {
      const spot = { x: x + Math.cos((k * Math.PI) / 8) * radius, z: z + Math.sin((k * Math.PI) / 8) * radius }
      return { ...spot, y: await heightAt(spot.x, spot.z) }
    }))
    const lowest = (spots) => spots.reduce((a, b) => (b.y < a.y ? b : a))
    // The sign on the map is a few metres off: the top is where the ground drops most around it.
    let best = { drop: 0 }
    for (const start of [middle, ...(await ring(middle, 6)), ...(await ring(middle, 12))]) {
      const y = await heightAt(start.x, start.z)
      const drop = y - lowest(await ring(start, 8)).y
      if (drop > best.drop) best = { ...start, y, drop }
    }
    if (!best.drop) continue
    const path = [best]
    while (path.length * FALL.step < FALL.longest) {
      const last = path.at(-1)
      const next = lowest(await ring(last, FALL.step))
      if ((last.y - next.y) / FALL.step < FALL.slope) break
      path.push(next)
    }
    if (best.y - path.at(-1).y < FALL.least) continue
    falls.push({ name, points: path.map(({ x, y, z }) => [x, y, z]), width: Math.max(FALL.width, farthest(points).size) })
  }
  return falls
}

/** Spots of the rock cliffs that can be seen from the roads, as [x, z, angle]: `angle` along the cliff. */
export function placeCliffs(lines, gapTo) {
  const taken = new Set()
  return lines.flatMap((line) =>
    walk(line).flatMap((p, i, all) => {
      const key = `${Math.round(p.x / CLIFF.every)},${Math.round(p.z / CLIFF.every)}`
      if (i % CLIFF.every || taken.has(key)) return [] // neighbour tiles draw the same line twice
      const gap = gapTo(p.x, p.z)
      if (gap > CLIFF.reach || gap < CLIFF.gap) return []
      taken.add(key)
      return [[p.x, p.z, direction(all[Math.max(0, i - 2)], all[Math.min(all.length - 1, i + 2)])]]
    }))
}

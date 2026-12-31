// Street lamps. No open data gives them on these roads: they stand where Japan lights its roads. The rest stays dark.
import { createFinder } from './signs.mjs'

const TOWN_REACH = 35 // buildings counted around a road point
const TOWN = 5 // from this many buildings, the street is lit
const TOWN_EVERY = 35
const APART = 25 // between any two lamps

/** Spots to light, the most useful first: { road, at, reason }. */
export function listLamps(roads, rules, signals, buildings) {
  const find = createFinder(roads)
  const lamps = roads.flatMap((_, road) => rules[road].crossings.map((at) => ({ road, at, reason: 'crossing' })))
  for (const spot of signals) {
    const hit = find(spot, 12)
    if (hit) lamps.push({ road: hit.road, at: hit.index, reason: 'junction' })
  }
  roads.forEach(({ links, junctions }, road) => {
    for (const { at } of links) lamps.push({ road, at, reason: 'junction' })
    for (const p of junctions) {
      const hit = find(p, 12)
      if (hit?.road === road) lamps.push({ road, at: hit.index, reason: 'junction' })
    }
  })
  const houses = buildings.map(({ outline }) => outline[0])
  roads.forEach(({ line }, road) => {
    for (let at = 0; at < line.length; at += 5) {
      const near = houses.filter((p) => Math.abs(p.x - line[at].x) < TOWN_REACH && Math.abs(p.z - line[at].z) < TOWN_REACH)
      if (near.length >= TOWN) lamps.push({ road, at, reason: 'town' })
    }
  })
  const kept = []
  for (const lamp of lamps) {
    const p = roads[lamp.road].line[lamp.at]
    const apart = lamp.reason === 'town' ? TOWN_EVERY : APART
    if (kept.every((other) => Math.hypot(other.p.x - p.x, other.p.z - p.z) >= apart)) kept.push({ ...lamp, p })
  }
  return kept.map(({ road, at, reason }) => ({ road, at, reason }))
}

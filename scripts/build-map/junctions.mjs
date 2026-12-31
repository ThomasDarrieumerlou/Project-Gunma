// Where roads meet: brings them to the same level, opens their edges and links them for the car.
import { roadEdges, SHOULDER } from '../../src/game/track.ts'
import { runsOf } from './road.mjs'

const CELL = 8
const REACH = 14 // furthest a road's centre can be from a spot on its surface
const SAME_LEVEL = 4 // more than this apart, one road passes over the other
const RAMP = 35 // distance over which a road joins the level of another
const APART = 60 // points between two parts of the same road that can meet
const VERGE = 1.5 // grass strip drawn along the edges
const LINK_EVERY = 20
const PAST = 2 // the surface goes on a little after the end, where the next road may start

/** Reads the surface of the roads anywhere. */
function createSurfaces(roads) {
  const edges = roads.map(roadEdges)
  const cells = new Map()
  roads.forEach(({ line }, road) =>
    line.forEach((p, index) => {
      const key = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`
      if (!cells.has(key)) cells.set(key, [])
      cells.get(key).push({ road, index })
    }),
  )
  /** The closest point of each road, or of each distinct part of a road, whose pavement covers the spot. */
  return function covering(x, z, y, accept, margin = 0) {
    const closest = new Map()
    const reach = Math.ceil(REACH / CELL)
    const [col, row] = [Math.floor(x / CELL), Math.floor(z / CELL)]
    for (let c = col - reach; c <= col + reach; c++) {
      for (let r = row - reach; r <= row + reach; r++) {
        for (const { road, index } of cells.get(`${c},${r}`) ?? []) {
          if (!accept(road, index)) continue
          const p = roads[road].line[index]
          const gap = Math.hypot(p.x - x, p.z - z)
          if (gap < (closest.get(road)?.gap ?? REACH)) closest.set(road, { road, index, gap })
        }
      }
    }
    return [...closest.values()].flatMap(({ road, index }) => {
      const { line, rights, banks } = roads[road]
      const p = line[index]
      const right = rights[index]
      const ahead = { x: right.z, z: -right.x }
      const [a, b] = [line[Math.max(0, index - 1)], line[Math.min(line.length - 1, index + 1)]]
      const slope = (b.y - a.y) / Math.hypot(b.x - a.x, b.z - a.z)
      const along = (x - p.x) * ahead.x + (z - p.z) * ahead.z
      const lateral = (x - p.x) * right.x + (z - p.z) * right.z
      const isPast = (index === 0 && along < -PAST) || (index === line.length - 1 && along > PAST)
      if (isPast || Math.abs(lateral) > edges[road][lateral < 0 ? 'left' : 'right'][index] + margin) return []
      const height = p.y + along * slope + lateral * banks[index]
      if (Math.abs(height - y) > SAME_LEVEL) return []
      const gradient = { x: ahead.x * slope + right.x * banks[index], z: ahead.z * slope + right.z * banks[index] }
      return [{ road, index, height, gradient }]
    })
  }
}

const smoothstep = (t) => t * t * (3 - 2 * t)

/** Spreads the corrections known at some points over the ramps around them. */
function spread(corrections) {
  const known = corrections.flatMap((value, i) => (value === null ? [] : [i]))
  if (!known.length) return corrections.map(() => 0)
  let next = 0
  return corrections.map((value, i) => {
    if (value !== null) return value
    while (next < known.length && known[next] < i) next++
    const [before, after] = [known[next - 1], known[next]]
    const share = (k, other) => {
      if (k === undefined) return 0
      const length = Math.min(RAMP, other === undefined ? RAMP : Math.abs(other - k))
      return corrections[k] * smoothstep(Math.max(0, 1 - Math.abs(i - k) / length))
    }
    return share(before, after) + share(after, before)
  })
}

/** Opens the edges of a road where `opens(index, side)` says so, on top of its known mouths, and cuts its rails there. */
export function openSides(data, opens = () => false) {
  const isKnown = (i, side) => data.mouths.some((m) => m.side === side && i >= m.from && i <= m.to)
  data.mouths = [-1, 1].flatMap((side) =>
    runsOf(data.line.map((_, i) => isKnown(i, side) || opens(i, side)))
      .filter((run) => run.value)
      .map(({ from, to }) => ({ from, to, side })),
  )
  const isMouth = (i, side) => data.mouths.some((m) => m.side === side && i >= m.from - 2 && i <= m.to + 2)
  data.rails = data.rails.flatMap((rail) =>
    runsOf(Array.from({ length: rail.to - rail.from + 1 }, (_, k) => isMouth(rail.from + k, rail.side)))
      .filter((run, _, runs) => !run.value && (runs.length === 1 || run.to - run.from > 3))
      .map((run) => ({ ...rail, from: rail.from + run.from, to: rail.from + run.to })),
  )
}

/** Changes the heights and banks of the roads, first ones first, and adds `mouths`, `under` and `links` to each. */
export function joinRoads(roads) {
  const isOther = (road, index) => (r, i) => r !== road || Math.abs(i - index) > APART

  const covering = createSurfaces(roads)

  // A road takes the level of those before it. Where a road meets itself, its start takes the level of the rest.
  roads.forEach(({ line, rights, banks }, road) => {
    const found = line.map((p, index) => {
      const accept = (r, i) => r < road || (r === road && index < APART && i - index > APART)
      return covering(p.x, p.z, p.y, accept)[0] ?? null
    })
    const lifts = spread(found.map((spot, i) => spot && spot.height - line[i].y))
    const tilts = spread(
      found.map((spot, i) => spot && spot.gradient.x * rights[i].x + spot.gradient.z * rights[i].z - banks[i]),
    )
    line.forEach((p, i) => {
      p.y += lifts[i]
      banks[i] += tilts[i]
    })
  })

  roads.forEach((data, road) => {
    const { line, rights, banks } = data
    const edges = roadEdges(data)
    const isUnder = line.map((p, i) => covering(p.x, p.z, p.y, (r, k) => r < road || (r === road && i < APART && k - i > APART)).length > 0)
    data.under = runsOf(isUnder).filter((run) => run.value).map(({ from, to }) => ({ from, to }))
    data.mouths = [-1, 1].flatMap((side) => {
      const isOpen = line.map((p, i) =>
        [SHOULDER, SHOULDER + VERGE].some((d) => {
          const across = side * (edges[side < 0 ? 'left' : 'right'][i] + d)
          const [x, z] = [p.x + rights[i].x * across, p.z + rights[i].z * across]
          return covering(x, z, p.y + across * banks[i], isOther(road, i), SHOULDER).length > 0
        }),
      )
      return runsOf(isOpen).filter((run) => run.value).map(({ from, to }) => ({ from, to, side }))
    })
    openSides(data)
    data.links ??= []
  })

  // Links go both ways, one every few metres where two roads overlap.
  roads.forEach(({ line }, road) => {
    const last = new Map()
    line.forEach((p, at) => {
      for (const spot of covering(p.x, p.z, p.y, isOther(road, at))) {
        const previous = last.get(spot.road)
        if (previous !== undefined && at - previous < LINK_EVERY) continue
        last.set(spot.road, at)
        roads[road].links.push({ at, road: spot.road, index: spot.index })
        roads[spot.road].links.push({ at: spot.index, road, index: at })
      }
    })
  })
}

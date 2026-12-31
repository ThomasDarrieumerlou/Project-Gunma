// Car parks: how one gets in from the road, and where the stalls are painted.
import { PARKING } from '../../src/game/roadStandards.ts'
import { pathDistance, polygonDistance } from './field.mjs'

const SMALLEST = 60 // square metres: below, a garden with one car
const FURTHEST = 60 // from a road
const SMALL = 700 // square metres: below, open on its whole front when it touches the road
const TOUCHES = 1.5 // metres between the road and the car park
const WAY_LENGTH = 90 // longest mapped way in
const WAY_REACH = 2.5 // a mapped way this close to the road or the car park is joined to it
const GUESS_LENGTH = 20 // longest way in that is guessed
const GUESS_SLOPE = 0.25
const INSIDE = 4 // metres a way in goes on inside
const ENTRANCES_APART = 12

const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t })

export const areaOf = (outline) =>
  Math.abs(outline.reduce((sum, p, i) => {
    const q = outline[(i + 1) % outline.length]
    return sum + (p.x * q.z - q.x * p.z) / 2
  }, 0))

/** Points along a line, a metre apart at most. */
export const walk = (points) => [
  ...points.slice(0, -1).flatMap((a, i) => {
    const count = Math.max(1, Math.ceil(gap(a, points[i + 1])))
    return Array.from({ length: count }, (_, k) => lerp(a, points[i + 1], k / count))
  }),
  points.at(-1),
]

/** Mapped ways from the car park to a road of the game: shortest ones, at most one per entrance. From the road inwards. */
function followWays(outline, ways, near) {
  const nodes = new Map()
  for (const { points } of ways) {
    points.forEach((p, i) => {
      if (!nodes.has(p.id)) nodes.set(p.id, { ...p, next: [] })
      if (i) {
        nodes.get(points[i - 1].id).next.push(p.id)
        nodes.get(p.id).next.push(points[i - 1].id)
      }
    })
  }
  const best = new Map()
  for (const node of nodes.values()) if (polygonDistance(outline, node.x, node.z) < WAY_REACH) best.set(node.id, { length: 0, from: null })
  const open = new Set(best.keys())
  const found = []
  while (open.size) {
    const id = [...open].reduce((a, b) => (best.get(b).length < best.get(a).length ? b : a))
    open.delete(id)
    const node = nodes.get(id)
    const { length } = best.get(id)
    if ((near(node.x, node.z, WAY_REACH)[0]?.distance ?? Infinity) < WAY_REACH) {
      const path = []
      for (let at = id; at !== null; at = best.get(at).from) path.push(nodes.get(at))
      if (found.every(([start]) => gap(start, path[0]) > ENTRANCES_APART)) found.push(path)
      continue
    }
    for (const to of node.next) {
      const total = length + gap(node, nodes.get(to))
      if (total > WAY_LENGTH || total >= (best.get(to)?.length ?? Infinity)) continue
      best.set(to, { length: total, from: id })
      open.add(to)
    }
  }
  return found.map((path) => path.map(({ x, z }) => ({ x, z })))
}

/** Starts a way on the edge of the road, and ends it well inside the car park. */
function trim(path, outline, near) {
  const points = walk(path)
  const start = near(points[0].x, points[0].z, 10)[0]
  if (start && start.distance > -1) {
    // From the road itself: straight across its edge.
    const p = points[0]
    const step = 0.5
    const slope = ['x', 'z'].map((axis) => (near(p.x + (axis === 'x' ? step : 0), p.z + (axis === 'z' ? step : 0), 12)[0]?.distance ?? 12) - start.distance)
    const size = Math.hypot(...slope) || 1
    points.unshift({ x: p.x - (slope[0] / size) * (start.distance + 1), z: p.z - (slope[1] / size) * (start.distance + 1) })
  }
  const enters = points.findIndex((p) => polygonDistance(outline, p.x, p.z) < -INSIDE)
  if (enters >= 0) return points.slice(0, enters + 1)
  const middle = innermost(outline)
  const last = points.at(-1)
  return [...points, lerp(last, middle, Math.min(1, INSIDE / gap(last, middle)))]
}

/** The spot furthest from the outline. */
export function innermost(outline) {
  const [xs, zs] = [outline.map((p) => p.x), outline.map((p) => p.z)]
  let best = { distance: Infinity }
  for (let x = Math.min(...xs); x <= Math.max(...xs); x++) {
    for (let z = Math.min(...zs); z <= Math.max(...zs); z++) {
      const distance = polygonDistance(outline, x, z)
      if (distance < best.distance) best = { x, z, distance }
    }
  }
  return best
}

/** Shortest way from the road that is not too steep and crosses no building. */
function guessWay(outline, near, groundAt, isBuilt, mouths) {
  const tries = walk([...outline, outline[0]])
    .flatMap((p) => {
      const spot = near(p.x, p.z, GUESS_LENGTH)[0]
      if (!spot) return []
      const isTaken = mouths[spot.road].some(({ from, to }) => spot.index > from - 6 && spot.index < to + 6)
      return isTaken ? [] : [{ p, spot }]
    })
    .sort((a, b) => a.spot.distance - b.spot.distance)
  for (const { p } of tries) {
    const path = trim([p], outline, near)
    const rise = Math.abs(groundAt(p.x, p.z) - near(p.x, p.z, GUESS_LENGTH)[0].height)
    if (rise > GUESS_SLOPE * Math.max(4, near(p.x, p.z, GUESS_LENGTH)[0].distance)) continue
    if (walk(path).some(({ x, z }) => isBuilt(x, z))) continue
    return path
  }
  return null
}

/**
 * The car parks of a map: { id, name, capacity, outline, origin, access, ways, isOpen }. `origin` and `access` tell what is
 * mapped, read on a photo or deduced; `access` is null when no way in is known. `fixes` corrects them by id. An open one can be entered all along the road.
 */
export function findParkings(lots, ways, { near, groundAt, isBuilt, mouths, hasSidewalk }, fixes = {}) {
  return lots.flatMap((lot) => {
    const fix = fixes[lot.id] ?? {}
    const outline = fix.outline ?? lot.outline
    if (!outline || areaOf(outline) < SMALLEST) return []
    const closest = walk([...outline, outline[0]]).map((p) => near(p.x, p.z, FURTHEST)[0]).filter(Boolean).sort((a, b) => a.distance - b.distance)[0]
    const parking = { id: lot.id, name: lot.name, capacity: lot.capacity, outline, origin: fix.outline ? 'photo' : 'mapped', isOpen: false, ...(fix.isStation && { isStation: true }) }
    if (!closest) return []
    // An empty list: its way in is on a street that is not in the game.
    if (fix.access && !fix.access.length) return [{ ...parking, access: null, ways: [] }]
    if (fix.access) return [{ ...parking, access: 'photo', ways: fix.access.map((path) => trim(path, outline, near)) }]
    const known = followWays(outline, ways, near)
    if (known.length && !fix.isOpen) return [{ ...parking, access: 'mapped', ways: known.map((path) => trim(path, outline, near)) }]
    const isOpen = fix.isOpen ?? (areaOf(outline) < SMALL && !hasSidewalk(closest))
    if (closest.distance < TOUCHES && isOpen) return [{ ...parking, access: 'deduced', ways: [trim([frontOf(outline, near)], outline, near)], isOpen: true }]
    const way = guessWay(outline, near, groundAt, isBuilt, mouths)
    return [{ ...parking, access: way ? 'deduced' : null, ways: way ? [way] : [] }]
  })
}

/** Middle of the side that touches the road. */
function frontOf(outline, near) {
  const front = walk([...outline, outline[0]]).filter((p) => (near(p.x, p.z, TOUCHES)[0]?.distance ?? Infinity) < TOUCHES)
  const middle = { x: front.reduce((sum, p) => sum + p.x, 0) / front.length, z: front.reduce((sum, p) => sum + p.z, 0) / front.length }
  return front.reduce((a, b) => (gap(b, middle) < gap(a, middle) ? b : a))
}

const FINE = 4 // squares per metre
const AROUND = 12 // metres
const APART = 12 // metres between two stalls that cannot be in the way of each other
const { stall: STALL, aisle: AISLE, margin: MARGIN } = PARKING

/** Do two rectangles { x, z, angle, width, length } overlap? `x`, `z` are at the middle. */
function overlap(a, b) {
  if (gap(a, b) > (Math.hypot(a.width, a.length) + Math.hypot(b.width, b.length)) / 2) return false
  const axes = [a, b].flatMap(({ angle }) => [[Math.cos(angle), Math.sin(angle)], [-Math.sin(angle), Math.cos(angle)]])
  const spread = ({ angle, width, length }, [x, z]) =>
    (Math.abs(Math.cos(angle) * x + Math.sin(angle) * z) * length + Math.abs(-Math.sin(angle) * x + Math.cos(angle) * z) * width) / 2
  return axes.every((axis) => Math.abs((b.x - a.x) * axis[0] + (b.z - a.z) * axis[1]) < spread(a, axis) + spread(b, axis) - 0.02)
}

/** The same question is asked many times: answers it once per square of 25 cm around the car park. */
function remember(outline, ask) {
  const [left, top] = [Math.min(...outline.map((p) => p.x)) - AROUND, Math.min(...outline.map((p) => p.z)) - AROUND]
  const cols = Math.ceil((Math.max(...outline.map((p) => p.x)) + AROUND - left) * FINE)
  const rows = Math.ceil((Math.max(...outline.map((p) => p.z)) + AROUND - top) * FINE)
  const answers = new Int8Array(cols * rows)
  return (x, z) => {
    const [c, r] = [Math.floor((x - left) * FINE), Math.floor((z - top) * FINE)]
    if (c < 0 || r < 0 || c >= cols || r >= rows) return false
    const i = r * cols + c
    if (!answers[i]) answers[i] = ask(left + (c + 0.5) / FINE, top + (r + 0.5) / FINE) ? 1 : -1
    return answers[i] > 0
  }
}

/** Whether `test(x, z)` holds everywhere in a rectangle, looked at every metre or so. */
function holdsIn({ x, z, angle, width, length }, test) {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
  const [across, along] = [Math.ceil(width), Math.ceil(length)]
  for (let i = 0; i <= along; i++) {
    const u = (i / along - 0.5) * (length - 0.1)
    for (let k = 0; k <= across; k++) {
      const v = (k / across - 0.5) * (width - 0.1)
      if (!test(x + cos * u - sin * v, z + sin * u + cos * v)) return false
    }
  }
  return true
}

/** Free space needed in front of a stall. `angle` is where a parked car would drive out. */
const frontOfStall = ({ x, z, angle, width, length }) => ({
  x: x + Math.cos(angle) * ((length + AISLE) / 2),
  z: z + Math.sin(angle) * ((length + AISLE) / 2),
  angle,
  width,
  length: AISLE,
})

/**
 * Stalls along the sides, then in double rows in the middle: { x, z, angle, width, length, isInner }. Each keeps its aisle free.
 * `isPaved(x, z)` is where a stall can be, `canDrive(x, z)` where a car can go to reach it. `isRoadside(x, z)`: no stall may
 * turn its back to an open front.
 */
export function layStalls(parking, isPaved, canDrive, isRoadside) {
  // The way in stays free. A small open car park may do without: its stalls are reached from the road.
  // Elsewhere the way may have to be kept free up to the middle, or the first stalls close it.
  const { outline, ways, isOpen } = parking
  const middle = innermost(outline)
  const isInside = remember(outline, (x, z) => polygonDistance(outline, x, z) < 0.05 && isPaved(x, z))
  const isDrivable = remember(outline, canDrive)
  const options = [ways, isOpen ? [] : ways.map((way) => [...way, middle])].map((kept) => {
    const isClear = remember(outline, (x, z) => kept.every((way) => pathDistance(way, PARKING.entrance / 2, x, z) > 0))
    return fillWith(parking, middle, (x, z) => isInside(x, z) && isClear(x, z), isDrivable, isRoadside)
  })
  // `remember` rounds the edges a little: the last word goes to the exact ones.
  return options.reduce((a, b) => (b.length > a.length ? b : a)).filter((stall) => holdsIn(frontOfStall(stall), canDrive))
}

function fillWith({ outline, ways, capacity }, middle, isFree, isDrivable, isRoadside) {
  const stalls = []
  const fits = (stall, others) => {
    const front = frontOfStall(stall)
    return (
      holdsIn(stall, isFree) &&
      holdsIn(front, isDrivable) &&
      others.every((other) => (other.x - stall.x) ** 2 + (other.z - stall.z) ** 2 > APART ** 2 || (!overlap(stall, other) && !overlap(front, other) && !overlap(frontOfStall(other), stall)))
    )
  }
  /** Stalls side by side from `start`, as many as fit. */
  const row = (start, direction, length, angle, others, isInner) => {
    const placed = []
    const all = [...others]
    for (let d = STALL.width / 2; d <= length - STALL.width / 2 + 0.01; d += STALL.width) {
      const stall = { x: start.x + Math.cos(direction) * d, z: start.z + Math.sin(direction) * d, angle, ...STALL, isInner }
      if (!fits(stall, all)) continue
      placed.push(stall)
      all.push(stall)
    }
    return placed
  }
  const best = (options) => options.reduce((a, b) => (b.length > a.length ? b : a), [])
  const steps = (size) => Array.from({ length: Math.ceil(size / 0.5) }, (_, k) => k * 0.5)

  const sides = outline
    .map((a, i) => ({ a, b: outline[(i + 1) % outline.length] }))
    .map(({ a, b }) => ({ a, length: gap(a, b), direction: Math.atan2(b.z - a.z, b.x - a.x) }))
    .sort((p, q) => q.length - p.length)
  for (const { a, length, direction } of sides) {
    if (length < 2 * STALL.width) continue
    const inwards = [direction + Math.PI / 2, direction - Math.PI / 2].find((angle) =>
      polygonDistance(outline, a.x + (Math.cos(direction) * length) / 2 + Math.cos(angle) * 0.2, a.z + (Math.sin(direction) * length) / 2 + Math.sin(angle) * 0.2) < 0)
    if (inwards === undefined || isRoadside(a.x + (Math.cos(direction) * length) / 2, a.z + (Math.sin(direction) * length) / 2)) continue
    // Against the border, or a little further in where another strip lies along it.
    stalls.push(...best([0, 0.5, 1, 1.5].flatMap((inset) => steps(STALL.width).map((shift) => {
      const depth = MARGIN + inset + STALL.length / 2
      const start = {
        x: a.x + Math.cos(direction) * shift + Math.cos(inwards) * depth,
        z: a.z + Math.sin(direction) * shift + Math.sin(inwards) * depth,
      }
      return row(start, direction, length - shift, inwards, stalls, false)
    }))))
  }
  const reach = Math.max(...outline.map((p) => gap(p, middle)))
  let directions = [sides[0].direction, sides[0].direction + Math.PI / 2]
  for (;;) {
    const more = best(directions.flatMap((direction) =>
      steps(2 * reach).flatMap((v) => [0, STALL.width / 2].map((shift) => {
        const across = direction + Math.PI / 2
        const placed = []
        for (const [side, angle] of [[-1, across + Math.PI], [1, across]]) {
          const offset = v - reach + (side * STALL.length) / 2
          const start = {
            x: middle.x + Math.cos(across) * offset - Math.cos(direction) * (reach + shift),
            z: middle.z + Math.sin(across) * offset - Math.sin(direction) * (reach + shift),
          }
          placed.push(...row(start, direction, 2 * reach, angle, [...stalls, ...placed], true))
        }
        return placed.length < 4 ? [] : placed
      }))))
    if (!more.length) break
    stalls.push(...more)
    directions = directions.filter((direction) => Math.abs(Math.sin(direction - more[0].angle)) > 0.9) // the next rows follow the first one
  }
  const kept = reachable(stalls, outline, ways, isDrivable)
  const allowed = capacity && capacity < kept.length ? kept.slice(0, capacity) : kept
  return reserve(allowed, ways)
}

/** Drops the stalls that a car cannot drive to from the way in, going round the others. */
function reachable(stalls, outline, ways, isDrivable) {
  const [xs, zs] = [outline.map((p) => p.x), outline.map((p) => p.z)]
  const key = (x, z) => `${x},${z}`
  const free = new Set()
  const ROOM = 1.1 // half a car
  for (let x = Math.floor(Math.min(...xs)) - 8; x <= Math.max(...xs) + 8; x++) {
    for (let z = Math.floor(Math.min(...zs)) - 8; z <= Math.max(...zs) + 8; z++) {
      const around = [[0, 0], [ROOM, 0], [-ROOM, 0], [0, ROOM], [0, -ROOM]]
      if (!around.every(([dx, dz]) => isDrivable(x + dx, z + dz))) continue
      if (stalls.some((s) => overlap(s, { x, z, angle: 0, width: 1, length: 1 }))) continue
      free.add(key(x, z))
    }
  }
  const flood = (start) => {
    const seen = new Set([start])
    const todo = [start]
    while (todo.length) {
      const [x, z] = todo.pop().split(',').map(Number)
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const next = key(x + dx, z + dz)
        if (!free.has(next) || seen.has(next)) continue
        seen.add(next)
        todo.push(next)
      }
    }
    return seen
  }
  const parts = []
  for (const spot of free) if (!parts.some((part) => part.has(spot))) parts.push(flood(spot))
  const holds = (part, p) => [0, 1].some((dx) => [0, 1].some((dz) => part.has(key(Math.floor(p.x) + dx, Math.floor(p.z) + dz))))
  const entered = parts.filter((part) => ways.some((way) => way.some((p) => holds(part, p))))
  const open = entered.length ? entered : parts.sort((a, b) => b.size - a.size).slice(0, 1)
  return stalls.filter((stall) => {
    const front = frontOfStall(stall)
    return open.some((part) => !holdsIn({ ...front, width: 1, length: AISLE - 2 }, (x, z) => !holds(part, { x, z })))
  })
}

/** Turns the stalls closest to the way in, two by two, into wide ones for wheelchairs. */
function reserve(stalls, ways) {
  if (stalls.length < PARKING.disabledFrom) return stalls
  const entrance = ways[0]?.at(-1) ?? stalls[0]
  let all = [...stalls]
  for (let k = 0; k < Math.ceil(stalls.length / PARKING.disabledEvery); k++) {
    const pairs = all.filter((s) => !s.isDisabled).flatMap((s) => {
      const beside = all.find((o) => !o.isDisabled && o.angle === s.angle && Math.abs(gap(o, s) - STALL.width) < 0.01)
      return beside ? [{ s, beside }] : []
    })
    if (!pairs.length) break
    const { s, beside } = pairs.reduce((a, b) => (gap(b.s, entrance) < gap(a.s, entrance) ? b : a))
    const shift = (PARKING.disabledWidth - STALL.width) / 2 / STALL.width
    const wide = { ...s, ...lerp(s, beside, shift), width: PARKING.disabledWidth, isDisabled: true }
    all = [...all.filter((o) => o !== s && o !== beside), wide]
  }
  return all
}

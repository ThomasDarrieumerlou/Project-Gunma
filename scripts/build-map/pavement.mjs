// Everything paved beside the roads themselves: rounded corners of junctions, car parks and their ways in. One surface, one
// height at each spot, joined to the roads.
import { Vector3 } from 'three'
import { MARKING, PARKING } from '../../src/game/roadStandards.ts'
import { pavedEdges, POINT_SPACING, roadEdges, SHOULDER } from '../../src/game/track.ts'
import { isOtherRoad, roundJunctions } from './corners.mjs'
import { chain, createRoadField, cutSquare, pathDistance, polygonDistance, roundCorners } from './field.mjs'
import { resample, rightsOf } from './geometry.mjs'
import { openSides } from './junctions.mjs'
import { findParkings, layStalls } from './parkings.mjs'
import { findShifts } from './strip.mjs'

const BLOCK = 4 // metres: the inside is made of such squares, the border of squares of 1 m
const TILE = 64 // metres: drawn together
const FAR = 3 // distance given to what is not paved
const OVERLAP = 0.5 // the surface goes on a little under the road
const UNDER = 0.3 // metres under a road from which the surface has its very height
const BESIDE = 1 // grass left between a road and a car park, except at the ways in
const BLEND = 8 // metres over which a car park leaves the level of the road
const LEVEL = 5 // metres around a spot of a car park over which its ground is evened out: the relief is noisy, asphalt is not
const STEEP = 0.12 // rise per metre from which the ground counts less: it is the bank beside a car park
const CLIFF = 1 // metres from the floor of a car park to the ground: more is not the car park any more
const BORDER = 8 // metres from the outline of a car park where it can be wrong
const CELL = 16 // metres, more than what counts around a spot
const BANK = 1.5 // strip of ground around the surface
const CLEARANCE = 0.06 // metres from the ground up to the surface
const CORNER_SLOPE = 0.3 // rise per metre from one road to the other, at most, in the corner of a junction
const RAMP = 0.2 // steepest slope of the surface: what is around a car park can be steeper, not its asphalt
const WALL = 0.4 // rise per metre: more is a wall, not the floor of a car park
const SHORT_WAY = 12 // points: a way in shorter than that has no room to move
const SMALL_LEVEL = 0.15 // share of a car park below which a level is not one of its floors
const DROP = 1.5 // metres down, just outside, from which a car park has a guard rail
const RAIL_END = 4 // metres from the end of a rail to the arc that carries it on

/** Whole numbers as a single one, much faster to look up than a text. */
const key = (x, z) => (x + 2 ** 25) * 2 ** 26 + z + 2 ** 25
const unkey = (at) => [Math.floor(at / 2 ** 26) - 2 ** 25, (at % 2 ** 26) - 2 ** 25]

/** The edge of the lanes at a sidewalk, the end of the shoulder elsewhere: a corner cuts through the sidewalks. */
function kerbEdges(road) {
  const { left, right } = roadEdges(road)
  const walked = { '-1': new Set(), 1: new Set() }
  for (const { from, side, widths } of road.sidewalks) widths.forEach((_, k) => walked[side].add(from + k))
  return {
    left: left.map((edge, i) => edge + (walked[-1].has(i) ? 0 : SHOULDER)),
    right: right.map((edge, i) => edge + (walked[1].has(i) ? 0 : SHOULDER)),
  }
}

const sidewalkAt = ({ sidewalks }, index, side) => {
  const found = sidewalks.find((s) => s.side === side && index >= s.from && index < s.from + s.widths.length)
  return found?.widths[index - found.from] ?? 0
}

/** The map draws a way in some metres beside its real place, over a wall sometimes: moves it to the flat strip next to it. */
async function settleWay(way, heightAt, isPrecise) {
  const line = resample(way.map(({ x, z }) => new Vector3(x, 0, z)))
  if (line.length < SHORT_WAY) return way
  const rights = rightsOf(line)
  const none = line.map(() => false)
  const isCoarse = await Promise.all(line.map(async (p) => !(await isPrecise(p.x, p.z))))
  const shifts = await findShifts({ line, rights, halfWidths: line.map(() => PARKING.entrance / 2), isHidden: none, isCoarse }, heightAt)
  return line.map((p, i) => ({ x: p.x + rights[i].x * shifts[i], z: p.z + rights[i].z * shifts[i] }))
}

/** Which spots of a car park are its floor. The outline can go a little past a wall: the few spots below it are not. */
export function findFloor(spots, heights) {
  const group = spots.map(() => -1)
  const sizes = []
  spots.forEach((_, first) => {
    if (group[first] >= 0) return
    const [own, queue] = [sizes.length, [first]]
    group[first] = own
    for (const i of queue) {
      spots.forEach((p, k) => {
        const gap = Math.hypot(p.x - spots[i].x, p.z - spots[i].z)
        if (group[k] >= 0 || gap > 3 || Math.abs(heights[k] - heights[i]) > 0.2 + gap * WALL) return
        group[k] = own
        queue.push(k)
      })
    }
    sizes.push(queue.length)
  })
  return group.map((own) => sizes[own] >= spots.length * SMALL_LEVEL)
}

/** The plane closest to weighted heights. `middle` is its height at the origin. */
export function createPlane() {
  let [w, wx, wz, wxx, wxz, wzz, h, hx, hz] = [0, 0, 0, 0, 0, 0, 0, 0, 0]
  return {
    add(x, z, height, share) {
      w += share
      wx += share * x
      wz += share * z
      wxx += share * x * x
      wxz += share * x * z
      wzz += share * z * z
      h += share * height
      hx += share * height * x
      hz += share * height * z
    },
    middle() {
      if (!w) return 0
      // Around the mean of the spots. The added metre keeps it level when they are all on a line.
      const [x, z, y] = [wx / w, wz / w, h / w]
      const [xx, xz, zz] = [wxx / w - x * x + 1, wxz / w - x * z, wzz / w - z * z + 1]
      const [xy, zy] = [hx / w - x * y, hz / w - z * y]
      const size = xx * zz - xz * xz
      return y - (x * (xy * zz - zy * xz) + z * (zy * xx - xy * xz)) / size
    },
  }
}

/** Smooth ground of the car parks, from the relief inside them: the banks around do not count. */
async function readGround(parkings, heightAt) {
  const samples = new Map()
  for (const { outline, ways } of parkings) {
    const [xs, zs] = [outline.map((p) => p.x), outline.map((p) => p.z)]
    const spots = ways.flat()
    for (let x = Math.floor(Math.min(...xs) / 2) * 2; x <= Math.max(...xs); x += 2) {
      for (let z = Math.floor(Math.min(...zs) / 2) * 2; z <= Math.max(...zs); z += 2) if (polygonDistance(outline, x, z) < -1) spots.push({ x, z })
    }
    const heights = await Promise.all(spots.map(({ x, z }) => heightAt(x, z)))
    // A car park is flat, its outline is not that precise.
    const shares = await Promise.all(spots.map(async ({ x, z }) => {
      const [east, west, south, north] = await Promise.all([[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dz]) => heightAt(x + dx, z + dz)))
      return 1 / (1 + (Math.hypot(east - west, south - north) / 2 / STEEP) ** 4)
    }))
    const isOnWay = (i) => i < ways.flat().length
    const isFloor = findFloor(spots, heights)
    const floor = spots.flatMap((p, i) => (isFloor[i] || isOnWay(i) ? [{ ...p, height: heights[i] }] : []))
    const gapTo = (p) => ({ x, z }) => Math.hypot(x - p.x, z - p.z)
    spots.forEach(({ x, z }, i) => {
      // What is not the floor is at the level of the closest one.
      if (!isFloor[i] && !isOnWay(i)) heights[i] = floor.toSorted((a, b) => gapTo(spots[i])(a) - gapTo(spots[i])(b))[0].height
      const cell = key(Math.floor(x / CELL), Math.floor(z / CELL))
      if (!samples.has(cell)) samples.set(cell, [])
      samples.get(cell).push({ x, z, height: heights[i], share: isFloor[i] || isOnWay(i) ? Math.max(0.01, shares[i]) : 0.01 })
    })
  }
  /** { height, weight }: the plane that fits the ground around best, so that a slope stays one. No weight far from any car park. */
  return (x, z) => {
    let weight = 0
    const plane = createPlane()
    for (const dx of [-1, 0, 1]) {
      for (const dz of [-1, 0, 1]) {
        for (const p of samples.get(key(Math.floor(x / CELL) + dx, Math.floor(z / CELL) + dz)) ?? []) {
          const gap = (p.x - x) ** 2 + (p.z - z) ** 2
          if (gap > CELL ** 2) continue
          weight += Math.exp(-gap / 18)
          plane.add(p.x - x, p.z - z, p.height, p.share * Math.exp(-gap / (2 * LEVEL ** 2)))
        }
      }
    }
    return { height: plane.middle(), weight: Math.min(1, weight / 0.5) }
  }
}

/** Where the outline of a car park goes past its floor, over a bank or a wall: more than 0, as a distance outside. */
async function findCliffs(parkings, ground, heightAt) {
  const found = new Map()
  for (const { outline } of parkings) {
    const [xs, zs] = [outline.map((p) => p.x), outline.map((p) => p.z)]
    for (let x = Math.floor(Math.min(...xs)); x <= Math.max(...xs); x++) {
      for (let z = Math.floor(Math.min(...zs)); z <= Math.max(...zs); z++) {
        const inside = -polygonDistance(outline, x, z)
        if (inside < 0 || inside > BORDER) continue
        found.set(key(x, z), Math.min(FAR, (Math.abs(ground(x, z).height - (await heightAt(x, z))) - CLIFF) / 2))
      }
    }
  }
  return found
}

/**
 * `lots` and `ways` come from osm.mjs, in metres. Changes the `mouths`, `rails` and `openLines` of the roads, and gives
 * { tiles, arcs, rails, parkings, isPaved, limits }.
 */
export async function buildPavement(roads, { lots, ways, fixes }, { heightAt, isPrecise, isBuilt }) {
  const kerbs = roads.map(kerbEdges)
  const paved = roads.map(pavedEdges)
  const lanes = roads.map(({ carriageways }) => ({ left: carriageways.map((w) => w / 2), right: carriageways.map((w) => w / 2) }))
  const surface = createRoadField(roads, kerbs)
  const outer = createRoadField(roads, paved)
  const lines = createRoadField(roads, lanes)

  const corners = roundJunctions(roads, kerbs, { surface, lines }, isBuilt)

  const raw = await readGround(lots.filter(({ outline }) => outline).map(({ outline }) => ({ outline, ways: [] })), heightAt)
  const parkings = findParkings(lots, ways, {
    near: outer,
    groundAt: (x, z) => raw(x, z).height,
    isBuilt,
    mouths: roads.map(({ mouths }) => mouths),
    hasSidewalk: ({ road, index, lateral }) => sidewalkAt(roads[road], index, lateral < 0 ? -1 : 1) > 0,
  }, fixes)
  for (const parking of parkings) {
    if (parking.access === 'mapped') parking.ways = await Promise.all(parking.ways.map((way) => settleWay(way, heightAt, isPrecise)))
  }
  const ground = await readGround(parkings, heightAt)

  const cliffs = await findCliffs(parkings, ground, heightAt)

  // Every source writes its distance on the corners of the squares of 1 m. The lowest one wins.
  const values = new Map()
  const write = ({ left, right, top, bottom }, distance, near) => {
    for (let x = Math.floor(left); x <= right; x++) {
      for (let z = Math.floor(top); z <= bottom; z++) {
        const own = distance(x, z)
        if (own > FAR) continue
        const value = Math.max(own, -OVERLAP - (near(x, z, OVERLAP + 1)[0]?.distance ?? Infinity))
        const at = key(x, z)
        if (value < (values.get(at) ?? FAR)) values.set(at, value)
      }
    }
  }
  const box = (points, margin) => ({
    left: Math.min(...points.map((p) => p.x)) - margin,
    right: Math.max(...points.map((p) => p.x)) + margin,
    top: Math.min(...points.map((p) => p.z)) - margin,
    bottom: Math.max(...points.map((p) => p.z)) + margin,
  })
  /** Between two roads that part at different heights, there is a bank or a wall, not a corner. */
  const isBank = (x, z) => {
    const [a, b] = surface(x, z, 4)
    return b && a.distance > 0 && Math.abs(a.height - b.height) > CORNER_SLOPE * (a.distance + b.distance)
  }
  for (const corner of corners) {
    const area = box([corner], corner.reach + 2)
    const banks = openBanks(area, isBank, (x, z) => corner.distance(x, z) >= 0)
    write(area, (x, z) => (banks.has(key(x, z)) ? FAR : corner.distance(x, z)), surface)
  }
  const roadGap = (x, z, reach = 12) => outer(x, z, reach)[0]?.distance ?? reach
  for (const { outline, ways: into, isOpen } of parkings) {
    const lot = (x, z) => Math.max(polygonDistance(outline, x, z), isBuilt(x, z) ? 0.3 : -Infinity, cliffs.get(key(x, z)) ?? -Infinity)
    const beside = (x, z) => Math.max(lot(x, z), BESIDE - roadGap(x, z))
    write(box(outline, 3), isOpen ? lot : beside, outer)
    const half = PARKING.entrance / 2
    for (const way of into) {
      const strip = (x, z) => pathDistance(way, half, x, z)
      write(box(way, half + 2), strip, outer)
      const reach = isOpen ? Math.max(...outline.map((p) => Math.hypot(p.x - way[0].x, p.z - way[0].z))) + 4 : half + 5
      const joined = roundCorners((x, z) => Math.min(roadGap(x, z), strip(x, z), isOpen ? lot(x, z) : Infinity), PARKING.entranceCorner, way[0], reach)
      const kept = isOpen ? (x, z) => Math.max(joined(x, z), lot(x, z) - 2) : (x, z) => Math.max(joined(x, z), strip(x, z) - PARKING.entranceCorner - 0.5)
      write(box([way[0]], reach), kept, outer)
    }
  }
  const valueAt = (x, z) => {
    const [col, row] = [Math.floor(x), Math.floor(z)]
    const [u, v] = [x - col, z - row]
    const at = (c, r) => values.get(key(c, r)) ?? FAR
    return (at(col, row) * (1 - u) + at(col + 1, row) * u) * (1 - v) + (at(col, row + 1) * (1 - u) + at(col + 1, row + 1) * u) * v
  }
  const isPaved = (x, z, margin = 0) => valueAt(x, z) < margin

  /** Metres to where the surface joins a road. Elsewhere, a wall or a bank can separate them. */
  const joinGap = (x, z) => Math.min(
    ...corners.map((c) => Math.hypot(c.x - x, c.z - z) - c.reach),
    ...parkings.flatMap(({ outline, ways: into, isOpen }) =>
      isOpen ? [polygonDistance(outline, x, z)] : into.map(([start]) => Math.hypot(start.x - x, start.z - z) - PARKING.entrance / 2 - PARKING.entranceCorner)),
  )
  const heights = new Map()
  const blended = (x, z) => {
    const at = key(Math.round(x * 1000), Math.round(z * 1000))
    let height = heights.get(at)
    if (height === undefined) {
      const roadsHere = surface(x, z, BLEND + 4)
      let [sum, weight] = [0, 0]
      for (const { distance, height: level } of roadsHere) {
        const share = 1 / (Math.max(0, distance + UNDER) + 0.05) ** 2
        sum += level * share
        weight += share
      }
      const own = ground(x, z)
      // Right beside a road, they join too, unless one is well above the other.
      const apart = weight ? Math.min(1, Math.max(0, Math.abs(own.height - sum / weight) - 0.5)) : 1
      const beside = Math.max(0, roadsHere[0]?.distance ?? 0)
      const away = roadsHere.length ? Math.min(1, Math.max(beside / BLEND, (joinGap(x, z) / BLEND) * apart * Math.min(1, beside))) : 1
      const share = weight ? own.weight * away * away * (3 - 2 * away) : 1
      height = (weight ? (sum / weight) * (1 - share) : 0) + own.height * share - 0.012 // a hair under the roads
      heights.set(at, height)
    }
    return height
  }

  // A car park beside a road, but not open on it, keeps its own level.
  const isJoined = (x, z) => {
    const distance = surface(x, z, 1)[0]?.distance ?? 1
    return distance < 0.3 && valueAt(x, z) < 0.5 - distance
  }
  const heightOf = evenOut(values, blended, isJoined)

  const { tiles, border } = cutTiles(values, heightOf)

  // Open the edges of the roads.
  roads.forEach((data, road) => {
    const opens = (i, side) => {
      const { line, rights } = data
      const name = side < 0 ? 'left' : 'right'
      return [kerbs[road][name][i], paved[road][name][i]].some((edge) => {
        const across = side * (edge + 0.5)
        return isPaved(line[i].x + rights[i].x * across, line[i].z + rights[i].z * across)
      })
    }
    openSides(data, opens)
    const covers = (i, side) => {
      const across = side * (lanes[road][side < 0 ? 'left' : 'right'][i] + 0.15)
      const [x, z] = [data.line[i].x + data.rights[i].x * across, data.line[i].z + data.rights[i].z * across]
      if ((lines(x, z, 1, isOtherRoad(road, i))[0]?.distance ?? 1) < 0) return true
      return corners.some((c) => Math.hypot(c.x - x, c.z - z) < c.lineReach && c.line(x, z) < 0)
    }
    data.openLines = [-1, 1].flatMap((side) => stretches(data.line.map((_, i) => covers(i, side))).map((s) => ({ ...s, side })))
  })

  const hasLine = ({ road, index }) => roads[road].lanes[index] > 1 || roads[road].laneWidths[index] >= MARKING.edgesFrom
  const arcs = corners.flatMap((corner) => drawArc(corner, lines, hasLine)).map((arc) => arc.map(([x, z]) => [x, heightOf(x, z) + 0.012, z]))

  // The ground around, a sidewalk that goes on around a corner, and the guard rails.
  const free = border.filter(([a, b]) => surface((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 1).every(({ distance }) => distance > 0.1))
  const rims = chain(free).filter((points) => points.length > 2).map((points) =>
    points.map(([x, z], i) => {
      const [before, after] = [points[Math.max(0, i - 1)], points[Math.min(points.length - 1, i + 1)]]
      const size = Math.hypot(after[0] - before[0], after[1] - before[1]) || 1
      const out = { x: (after[1] - before[1]) / size, z: -(after[0] - before[0]) / size }
      const isNearCorner = corners.some((c) => Math.hypot(c.x - x, c.z - z) < c.reach)
      const walkway = isNearCorner ? sidewalkBeside(roads, surface(x, z, 3)[0]) : 0
      const width = [BANK, 1, 0.5].map((w) => w + walkway).find((w) => {
        const spot = [x + out.x * w, z + out.z * w]
        return !isPaved(...spot) && (outer(...spot, 1)[0]?.distance ?? 1) > 0
      }) ?? 0.2
      return { x, z, y: heightOf(x, z), out, width, walkway: Math.min(walkway, width) }
    }),
  )
  const rails = await placeRails(rims, roads, parkings, heightAt)

  const placed = parkings.map((parking) => {
    const isInside = (x, z) => isPaved(x, z, -0.1)
    const drivable = (x, z) => isInside(x, z) || ((parking.isOpen || parking.ways.some((way) => pathDistance(way, 8, x, z) < 0)) && roadGap(x, z, 1) < 0)
    if (parking.isStation) return { ...parking, stalls: [] }
    return { ...parking, stalls: layStalls(parking, isInside, drivable, (x, z) => parking.isOpen && roadGap(x, z, 3) < 2.5).map((stall) => ({ ...stall, y: heightOf(stall.x, stall.z) })) }
  })

  // From the surface as it is drawn: the corners and the middle of each triangle.
  const limits = tiles.flatMap(({ points, triangles }) => [
    ...points.map(([x, y, z]) => [x, z, y - CLEARANCE]),
    ...Array.from({ length: triangles.length / 3 }, (_, i) => {
      const [a, b, c] = [0, 1, 2].map((k) => points[triangles[3 * i + k]])
      return [(a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3, (a[1] + b[1] + c[1]) / 3 - CLEARANCE]
    }),
  ])
  return { tiles, arcs, rims, rails, parkings: placed, corners, isPaved, limits, heightOf }
}

/**
 * The same heights, nowhere steeper than RAMP along the surface, without its bumps. What `isJoined(x, z)` keeps its level: the
 * roads. `values` tells how far each spot is from what is paved.
 */
export function evenOut(values, heightOf, isJoined) {
  const spots = [...values].filter(([, value]) => value < 1).map(([at]) => at)
  const ranks = new Map(spots.map((at, i) => [at, i]))
  const places = spots.map(unkey)
  const first = places.map(([x, z]) => heightOf(x, z))
  const joined = places.map(([x, z]) => isJoined(x, z))
  const near = places.map(([x, z]) => {
    const found = []
    for (const dx of [-1, 0, 1]) for (const dz of [-1, 0, 1]) {
      const rank = dx || dz ? ranks.get(key(x + dx, z + dz)) : undefined
      if (rank !== undefined) found.push([rank, Math.hypot(dx, dz) * RAMP])
    }
    return found
  })
  /** Lowest (sign 1) or highest (sign -1) height that the others allow, going along the surface. */
  const reach = (start, sign) => {
    const heights = start.map((height) => height * sign)
    let queue = heights.map((_, i) => i).filter((i) => heights[i] < Infinity)
    while (queue.length) {
      const next = new Set()
      for (const i of queue) {
        for (const [k, rise] of near[i]) {
          if (heights[i] + rise >= heights[k] - 1e-6) continue
          heights[k] = heights[i] + rise
          next.add(k)
        }
      }
      queue = [...next]
    }
    return heights.map((height) => height * sign)
  }
  const middle = (heights, low, high) => heights.map((height, i) => (low[i] > high[i] ? (low[i] + high[i]) / 2 : Math.min(high[i], Math.max(low[i], height))))
  // Within reach of the roads first, then of each other.
  const [low, high] = [-1, 1].map((sign) => reach(first.map((height, i) => (joined[i] ? height : sign * Infinity)), sign))
  const held = middle(first, low, high)
  const [above, below] = [-1, 1].map((sign) => reach(held, sign))
  let even = held.map((height, i) => (joined[i] ? first[i] : (above[i] + below[i]) / 2))
  for (let pass = 0; pass < 4; pass++) {
    even = even.map((height, i) => (joined[i] || !near[i].length ? height : (height + near[i].reduce((sum, [k]) => sum + even[k], 0) / near[i].length) / 2))
  }
  return (x, z) => {
    const [col, row] = [Math.floor(x), Math.floor(z)]
    let [sum, weight] = [0, 0]
    for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const rank = ranks.get(key(col + dx, row + dz))
      if (rank === undefined) continue
      const share = Math.abs(1 - dx - (x - col)) * Math.abs(1 - dz - (z - row)) + 1e-9
      sum += (even[rank] - first[rank]) * share
      weight += share
    }
    return heightOf(x, z) + (weight ? sum / weight : 0)
  }
}

function stretches(flags) {
  const found = []
  flags.forEach((flag, i) => {
    if (!flag) return
    if (found.at(-1)?.to === i - 1) found.at(-1).to = i
    else found.push({ from: i, to: i })
  })
  return found
}

/** Spots of a bank that reaches the ground outside the corner. One with asphalt all around would only be a hole in the junction. */
export function openBanks({ left, right, top, bottom }, isBank, isOutside) {
  const banks = new Set()
  const open = []
  for (let x = Math.floor(left); x <= right; x++) {
    for (let z = Math.floor(top); z <= bottom; z++) {
      if (!isBank(x, z)) continue
      banks.add(key(x, z))
      if (isOutside(x, z)) open.push([x, z])
    }
  }
  const kept = new Set(open.map(([x, z]) => key(x, z)))
  for (const [x, z] of open) {
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const at = key(x + dx, z + dz)
      if (!banks.has(at) || kept.has(at)) continue
      kept.add(at)
      open.push([x + dx, z + dz])
    }
  }
  return kept
}

/** Triangles of the surface, in tiles of [x, y, z] points, and its border. */
function cutTiles(values, heightOf) {
  const at = (x, z) => values.get(key(x, z)) ?? FAR
  const blocks = new Map()
  for (const [spot, value] of values) {
    if (value >= 0) continue
    const [x, z] = unkey(spot)
    for (const dx of [0, -1]) for (const dz of [0, -1]) blocks.set(key(Math.floor((x + dx) / BLOCK), Math.floor((z + dz) / BLOCK)), null)
  }
  for (const block of blocks.keys()) {
    const [c, r] = unkey(block)
    let isFull = true
    for (let x = 0; x <= BLOCK; x++) for (let z = 0; z <= BLOCK; z++) if (at(c * BLOCK + x, r * BLOCK + z) >= 0) isFull = false
    blocks.set(block, isFull)
  }
  const tiles = new Map()
  const border = []
  const add = (block, polygon) => {
    const name = key(Math.floor((block[0] * BLOCK) / TILE), Math.floor((block[1] * BLOCK) / TILE))
    if (!tiles.has(name)) tiles.set(name, { points: [], triangles: [], known: new Map() })
    const { points, triangles, known } = tiles.get(name)
    const corners = polygon.map(([x, z]) => {
      const id = key(Math.round(x * 1000), Math.round(z * 1000))
      if (!known.has(id)) {
        known.set(id, points.length)
        points.push([x, heightOf(x, z), z])
      }
      return known.get(id)
    })
    for (let k = 1; k < corners.length - 1; k++) {
      const triangle = [corners[0], corners[k + 1], corners[k]]
      if (new Set(triangle).size === 3) triangles.push(...triangle)
    }
  }
  for (const [block, isFull] of blocks) {
    const [c, r] = unkey(block)
    const [x0, z0] = [c * BLOCK, r * BLOCK]
    if (isFull) {
      // Next to a block of small squares, the same points on the common side.
      const ring = []
      const side = (dc, dr, spot) => {
        const step = blocks.get(key(c + dc, r + dr)) ? BLOCK : 1
        for (let k = 0; k < BLOCK; k += step) ring.push(spot(k))
      }
      side(0, -1, (k) => [x0 + k, z0])
      side(1, 0, (k) => [x0 + BLOCK, z0 + k])
      side(0, 1, (k) => [x0 + BLOCK - k, z0 + BLOCK])
      side(-1, 0, (k) => [x0, z0 + BLOCK - k])
      const middle = [x0 + BLOCK / 2, z0 + BLOCK / 2]
      ring.forEach((p, k) => add([c, r], [middle, p, ring[(k + 1) % ring.length]]))
      continue
    }
    for (let x = x0; x < x0 + BLOCK; x++) {
      for (let z = z0; z < z0 + BLOCK; z++) {
        const cut = cutSquare([at(x, z), at(x + 1, z), at(x + 1, z + 1), at(x, z + 1)])
        if (cut.polygon.length < 3) continue
        const move = ([u, v]) => [x + u, z + v]
        add([c, r], cut.polygon.map(move))
        border.push(...cut.border.map((piece) => piece.map(move)))
      }
    }
  }
  return { tiles: [...tiles.values()].map(({ points, triangles }) => ({ points, triangles })), border }
}

/** The edge line that turns from a road into the other. */
function drawArc({ x, z, line, lineReach }, lines, hasLine) {
  const step = 0.5
  const count = Math.ceil(lineReach / step)
  const value = (c, r) => line(x + c * step, z + r * step)
  const pieces = []
  for (let c = -count; c < count; c++) {
    for (let r = -count; r < count; r++) {
      const move = ([u, v]) => [x + (c + u) * step, z + (r + v) * step]
      pieces.push(...cutSquare([value(c, r), value(c + 1, r), value(c + 1, r + 1), value(c, r + 1)]).border.map((piece) => piece.map(move)))
    }
  }
  const turning = pieces.filter(([a, b]) => {
    const near = lines((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 14)
    return near.length > 1 && near[0].distance > 0.1 && near.slice(0, 2).every(hasLine)
  })
  return chain(turning).filter((points) => points.length > 2)
}

/** Width of the sidewalk that ends at a corner, on the closest road. */
function sidewalkBeside(roads, spot) {
  if (!spot) return 0
  const side = spot.lateral < 0 ? -1 : 1
  for (let d = 0; d < 12; d++) {
    for (const index of [spot.index - d, spot.index + d]) {
      const width = sidewalkAt(roads[spot.road], index, side)
      if (width) return width
    }
  }
  return 0
}

/** Guard rails off the roads: around a corner that joins two of them, and where a car park ends on a drop. */
async function placeRails(rims, roads, parkings, heightAt) {
  const edges = roads.map(pavedEdges)
  const ends = roads.flatMap((data, road) => data.rails.flatMap(({ from, to, side }) =>
    [from, to].map((i) => {
      const offset = side * (edges[road][side < 0 ? 'left' : 'right'][i] - SHOULDER)
      return { x: data.line[i].x + data.rights[i].x * offset, z: data.line[i].z + data.rights[i].z * offset }
    })))
  const isRailed = (p) => ends.some((end) => Math.hypot(end.x - p.x, end.z - p.z) < RAIL_END)
  const found = []
  for (const rim of rims) {
    const isJoint = Math.hypot(rim[0].x - rim.at(-1).x, rim[0].z - rim.at(-1).z) > 1 && isRailed(rim[0]) && isRailed(rim.at(-1)) && !rim.some((p) => p.walkway)
    const isAbove = await Promise.all(rim.map(async ({ x, y, z, out }) => {
      if (isJoint) return true
      if (!parkings.some(({ outline }) => polygonDistance(outline, x, z) < 1)) return false
      return y - (await heightAt(x + out.x * 3, z + out.z * 3)) > DROP
    }))
    for (const { from, to } of stretches(isAbove)) {
      const points = rim.slice(from, to + 1)
      const spaced = [points[0]]
      for (const p of points) if (Math.hypot(p.x - spaced.at(-1).x, p.z - spaced.at(-1).z) >= POINT_SPACING) spaced.push(p)
      if (spaced.length > 5) found.push(spaced)
    }
  }
  return found
}

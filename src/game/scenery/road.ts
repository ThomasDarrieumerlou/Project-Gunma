import {
  BufferAttribute,
  BufferGeometry,
  Float32BufferAttribute,
  Mesh,
  type Group,
  type Material,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { MARKING, TAPER } from '../roadStandards'
import { KERB, KERB_FACE, POINT_SPACING, SHOULDER, VERGE_STEPS, type Track } from '../track'
import type { Surface } from '../physics/World'
import { roadStateBytes } from '../roadStates'
import { frostAt } from '../weather/ice'
import { gatherLeaves, shedAt } from '../weather/litter'
import { poolAt } from '../weather/puddles'
import { createAsphalt, createConcrete, createRoadPaint, createRubber, POOL_ATTRIBUTE, REACH, ROAD_ATTRIBUTE, SOIL_CODE, STATE_ATTRIBUTE } from './surfaces'
import { concreteSettings, paintSettings } from './surfaceSettings'
import type { Terrain } from './terrain'
import { createGrooves } from './grooves'
import { buildAll, squareOf, type Plan } from './plots'
import { createSkids, findSkids } from './skids'
import { createWear } from './wear'
import { findZebras } from './zebras'

const LONGEST = 400 / POINT_SPACING // road points per mesh, for frustum culling
const SHORTEST = 60 / POINT_SPACING
const STRIPE = MARKING.crossing.width
const STRIPES = 8 // on each side of the middle, for the widest road
const STEEP = 1.5 // rise per metre from which the ground is held by a concrete wall
const WALL_HEIGHT = 60 // centimetres: a smaller step is just earth
const WALL_STRIPS = 3 // further from the road, a steep slope is natural
const BANK_REACH = 10 / POINT_SPACING
const WALL_REACH = 5 / POINT_SPACING // points each way that must agree: no lone patch of concrete

/** A line along the road: at each point, metres to the right of the centre and metres above the surface. */
type Edge = (i: number) => [offset: number, height: number]
/** What the surface must know of a point of the road, at an offset from the centre: see ROAD_ATTRIBUTE. */
type Detail = (i: number, offset: number) => [near: number, lane: number, along: number]

/** Position of the line between the two directions, from -1 to 1 across the lanes, with gradual changes. */
function centrePositions({ lanes, lanesAhead }: Track): number[] {
  const reach = TAPER / 2 / POINT_SPACING
  // One lane or one direction: no such line, stay in the middle.
  const positions = lanes.map((count, i) => (isShared(count, lanesAhead[i]!) ? (2 * lanesAhead[i]!) / count - 1 : 0))
  return positions.map((_, i) => {
    const near = positions.slice(Math.max(0, i - reach), i + reach + 1)
    return near.reduce((sum, position) => sum + position, 0) / near.length
  })
}

/** Both directions have a lane of their own. */
const isShared = (lanes: number, ahead: number) => ahead > 0 && ahead < lanes

const BESIDE = ['gutter', 'covered', 'concrete', 'stone', 'net'] as const

/** One set for all the roads: pieces of the same material can be drawn together. */
export const createRoadMaterials = (terrain: Terrain) => ({
  asphalt: createAsphalt(),
  white: createRoadPaint(paintSettings.white),
  amber: createRoadPaint(paintSettings.yellow),
  hatched: createRoadPaint(paintSettings.white, { isHatched: true }),
  pavement: createConcrete('sidewalk'),
  beside: [terrain.material, ...BESIDE.map((kind) => createConcrete(kind))],
  rubber: createRubber(),
})

type RoadMaterials = ReturnType<typeof createRoadMaterials>
/** One thing along a road, between two of its points. */
type Layer = (from: number, to: number) => Mesh | null

/** Cuts a road where it goes from a square of the map to another: first and last points of each section. */
export function cutBySquare({ points }: Pick<Track, 'points'>): [from: number, to: number][] {
  const last = points.length - 1
  const keyAt = (i: number) => squareOf(points[i]![0], points[i]![2]).join()
  const cuts = [0]
  for (let i = 1, here = keyAt(0); i < last - SHORTEST; i++) {
    const key = keyAt(i)
    const length = i - cuts.at(-1)!
    if ((key === here || length < SHORTEST) && length < LONGEST) continue
    here = key
    cuts.push(i)
  }
  return cuts.map((from, k) => [from, cuts[k + 1] ?? last])
}

/** The roads, in sections. Each one first gets the leaves of the trees around it, that must be planted. */
export function planRoads(tracks: Track[], terrain: Terrain, materials = createRoadMaterials(terrain)): Plan {
  const plots = tracks.flatMap((track) => {
    let layers: Layer[] | undefined
    return cutBySquare(track).map(([from, to]) => {
      const [x, , z] = track.points[(from + to) >> 1]!
      return {
        x, z,
        *build() {
          gatherLeaves(track, terrain.surface, from, to)
          for (const layer of (layers ??= layRoad(track, terrain, materials))) {
            const mesh = layer(from, to)
            if (mesh) yield mesh
          }
        },
      }
    })
  })
  return { plots, materials: Object.values(materials).flat() }
}

export const createRoad = (track: Track, terrain: Terrain, materials?: RoadMaterials): Group => buildAll(planRoads([track], terrain, materials))

function layRoad(track: Track, terrain: Terrain, { asphalt, white, amber, hatched, pavement, beside, rubber }: RoadMaterials): Layer[] {
  const layers: Layer[] = []
  /** Whether a point belongs to a section: the last one of a road has nobody after it. */
  const isWithin = (at: number, start: number, end: number) => at >= start && (at < end || end === track.points.length - 1)
  const centres = centrePositions(track)
  const { points, lanes, lanesAhead, carriageways, laneWidths, left, right, banks } = track

  const across = (i: number, offset: number) => Math.min(1, Math.abs(offset) / ((offset < 0 ? left : right)[i]! + SHOULDER))
  const inTheOpen = (i: number) => !(track.isInTunnel(i) && track.isInTunnel(i + 1))

  /** Extrudes the strips between edges, from left to right, along the road. `pick` gives the material of each piece, if any. */
  const addStrips = (edges: Edge[], materials: Material[], pick: (i: number, strip: number) => number | null, solid?: Surface, detail?: Detail) => {
    layers.push((start, end) => {
      const row = edges.length
      // What each piece is made of, and how many there are of each: loading time goes here, with the longest maps.
      const picked = new Int8Array((end - start) * (row - 1)).fill(-1)
      const counts = materials.map(() => 0)
      let [from, to] = [end, start]
      for (let i = start, k = 0; i < end; i++) {
        for (let strip = 0; strip < row - 1; strip++, k++) {
          const material = pick(i, strip)
          if (material === null) continue
          picked[k] = material
          counts[material]!++
          from = Math.min(from, i)
          to = i + 1
        }
      }
      if (from >= to) return null
      // Only what is drawn: a zebra crossing is a few metres of its section.
      const firsts = counts.map((_, material) => 6 * counts.slice(0, material).reduce((sum, count) => sum + count, 0))
      const next = [...firsts]
      const indices = new Uint16Array(6 * counts.reduce((sum, count) => sum + count, 0))
      for (let i = from, k = (from - start) * (row - 1); i < to; i++) {
        for (let strip = 0; strip < row - 1; strip++, k++) {
          const material = picked[k]!
          if (material < 0) continue
          const a = (i - from) * row + strip
          const at = next[material]!
          indices[at] = a
          indices[at + 1] = indices[at + 3] = a + 1
          indices[at + 2] = indices[at + 5] = a + row
          indices[at + 4] = a + row + 1
          next[material] = at + 6
        }
      }
      const size = 3 * row * (to - from + 1)
      const [positions, details] = [new Float32Array(size), detail && new Float32Array(size)]
      const pools = new Int8Array((size / 3) * 4) // from -1 to 1 for the graphics card
      const states = detail && solid !== 'ground' ? new Int8Array(pools.length) : null
      for (let i = from, k = 0, p = 0; i <= to; i++) {
        const frost = frostAt(track, i)
        const state = states && roadStateBytes(track, i)
        for (const edge of edges) {
          const [offset, height] = edge(i)
          positions.set(track.pointAt(i, offset, height), k)
          details?.set(detail!(i, offset), k)
          pools[p] = 127 * poolAt(track, i, offset)
          pools[p + 1] = 127 * frost
          pools[p + 2] = 127 * across(i, offset)
          pools[p + 3] = 127 * (1 - shedAt(track, i, offset))
          if (state) states.set(state, p)
          k += 3
          p += 4
        }
      }
      const geometry = new BufferGeometry()
      geometry.setAttribute('position', new BufferAttribute(positions, 3))
      if (details) geometry.setAttribute(ROAD_ATTRIBUTE, new BufferAttribute(details, 3))
      geometry.setAttribute(POOL_ATTRIBUTE, new BufferAttribute(pools, 4, true))
      if (states) geometry.setAttribute(STATE_ATTRIBUTE, new BufferAttribute(states, 4, true))
      geometry.setIndex(new BufferAttribute(indices, 1))
      counts.forEach((count, material) => {
        if (count) geometry.addGroup(firsts[material]!, 6 * count, material)
      })
      geometry.computeVertexNormals()
      const mesh = new Mesh(geometry, materials)
      mesh.userData.solid = solid
      return mesh
    })
  }
  const addRibbon = (left: Edge, right: Edge, material: Material, visible: (i: number) => boolean = () => true, solid?: Surface, detail?: Detail) =>
    addStrips([left, right], [material], (i) => (visible(i) ? 0 : null), solid, detail)

  const materialOf = (kind: (typeof BESIDE)[number]) => 1 + BESIDE.indexOf(kind)

  /** Offsets from the centre line, negative on the left. */
  const paved = (i: number, side: number) => side * ((side < 0 ? left : right)[i]! + SHOULDER)
  const whiteLine = (i: number) => carriageways[i]! / 2
  const centre = (i: number) => whiteLine(i) * centres[i]!
  const wear = createWear(track)
  const painted: Detail = (i, offset) => [wear(i, offset), offset, i * POINT_SPACING]
  const paint = (offset: (i: number) => number, width: number, material: Material, visible: (i: number) => boolean = () => true) =>
    addRibbon(
      (i) => [offset(i) - width / 2, 0.02],
      (i) => [offset(i) + width / 2, 0.02],
      material,
      (i) => visible(i) && !track.isUnder(i),
      undefined,
      painted,
    )

  // Two halves: the surface then follows the centre line exactly and never hides the paint.
  // On another road, a hair lower: that one keeps its markings.
  const surface = (i: number) => (track.isUnder(i) ? -0.01 : 0)
  /** Earth beside the asphalt: not on a bridge, in a tunnel, or where another paved surface touches it. */
  const hasEarth = (i: number, side: -1 | 1) =>
    !track.isUnder(i) && !track.isInTunnel(i) && track.bedAt(i, side) === null && !track.isMouth(i, side) && (side < 0 ? track.verges.left : track.verges.right)[i]!.length > 0 && !track.roadsideAt(i, side).drain
  const worn = (side: -1 | 1): Detail => (i, offset) => [
    hasEarth(i, side) ? REACH - side * (paved(i, side) - offset) : 0.01, // still a road
    ((offset + whiteLine(i)) * lanes[i]!) / carriageways[i]!,
    i * POINT_SPACING,
  ]
  addRibbon((i) => [paved(i, -1), surface(i)], (i) => [centre(i), surface(i)], asphalt, undefined, 'road', worn(-1))
  addRibbon((i) => [centre(i), surface(i)], (i) => [paved(i, 1), surface(i)], asphalt, undefined, 'road', worn(1))
  const isDash = (i: number, { dash, gap }: { dash: number; gap: number }) => (i * POINT_SPACING) % (dash + gap) < dash
  // As in Japan: solid amber where overtaking is forbidden, dashed white elsewhere.
  const hasCentre = (i: number) => isShared(lanes[i]!, lanesAhead[i]!) && !track.isCrossing(i, 1)
  paint(centre, MARKING.noOvertaking.width, amber, (i) => hasCentre(i) && !track.canOvertake(i))
  paint(centre, MARKING.centre.width, white, (i) => hasCentre(i) && track.canOvertake(i) && isDash(i, MARKING.centre))
  for (let k = -STRIPES; k <= STRIPES; k++) {
    const offset = 2 * k * STRIPE
    paint(() => offset, STRIPE, white, (i) => track.isCrossing(i) && Math.abs(offset) < Math.min(whiteLine(i), whiteLine(i + 1)) - STRIPE)
  }
  for (const count of new Set(lanes)) {
    for (let lane = 1; lane < count; lane++) {
      const visible = (i: number) =>
        isDash(i, MARKING.lane) &&
        !track.isCrossing(i, 1) &&
        lanes[i] === count &&
        carriageways[i]! / count >= MARKING.laneFrom &&
        lane !== lanesAhead[i] // that one is the centre line
      paint((i) => whiteLine(i) * ((2 * lane) / count - 1), MARKING.lane.width, white, visible)
    }
  }
  layers.push((start, end) => {
    const stops = track.stopLines.filter(({ at }) => isWithin(at, start, end) && !track.isUnder(at)).map(({ at, facing }) => {
      // Across the lanes of those who stop: they keep left.
      const [from, to] = facing > 0 ? [-whiteLine(at), centre(at)] : [centre(at), whiteLine(at)]
      return createStopLine(track, at, from, to)
    })
    return stops.length ? new Mesh(mergeGeometries(stops), white) : null
  })
  const hasEdgeLine = (i: number) => lanes[i]! > 1 || laneWidths[i]! >= MARKING.edgesFrom
  for (const side of [-1, 1] as const) {
    const [edge, outer, verges] = side < 0 ? [left, track.leftPaved, track.verges.left] : [right, track.rightPaved, track.verges.right]
    const isOpen = (i: number) => track.isMouth(i, side) || track.isMouth(i + 1, side)
    // Dashed along a bay: cars may cross it to stop.
    const bays = new Set(track.bays.filter((bay) => bay.side === side).flatMap((bay) => bay.widths.map((_, k) => bay.from + k)))
    paint((i) => side * whiteLine(i), MARKING.edge.width, white, (i) => hasEdgeLine(i) && !track.hasOpenLine(i, side) && !track.hasOpenLine(i + 1, side) && (!bays.has(i) || isDash(i, MARKING.bay)))
    const room = points.map((_, i) => {
      const isFree = lanes[i]! > 1 && !track.isUnder(i) && !track.isInTunnel(i) && !isOpen(i) && !track.hasOpenLine(i, side) && !bays.has(i) && !track.isCrossing(i, 2)
      return isFree ? edge[i]! - whiteLine(i) : 0
    })
    const zebras = findZebras(room, points)
    const [near, far] = [(i: number) => side * (whiteLine(i) + MARKING.edge.width), (i: number) => side * Math.max(whiteLine(i) + MARKING.edge.width, edge[i]! - MARKING.zebra.margin)]
    addRibbon((i) => [side < 0 ? far(i) : near(i), 0.02], (i) => [side < 0 ? near(i) : far(i), 0.02], hatched, (i) => zebras[i]! && zebras[i + 1]!, undefined, painted)
    /** Adds strips given from the road outwards. */
    const addOutwards = (edges: Edge[], materials: Material[], pick: (i: number, strip: number) => number | null, solid?: Surface, detail?: Detail) =>
      side < 0
        ? addStrips(edges.toReversed(), materials, (i, strip) => pick(i, edges.length - 2 - strip), solid, detail)
        : addStrips(edges, materials, pick, solid, detail)

    addOutwards([(i) => [side * (edge[i]! + 0.04), 0.02], (i) => [side * (edge[i]! + SHOULDER), 0.02]], [beside[1]!], (i) =>
      track.hasGutter(i, side) && !isOpen(i) ? 0 : null, undefined, (i, offset) => [REACH - Math.abs(offset - side * edge[i]!), 0, i * POINT_SPACING])

    const isPath = (i: number) => track.isSidewalk(i, side)
    // Lowered to the road, a hair under it, where cars cross.
    const step = (i: number) => (!isPath(i) ? 0 : isOpen(i) ? -0.03 : KERB)
    addOutwards(
      [(i) => [side * edge[i]!, -0.02], (i) => [side * (edge[i]! + KERB_FACE), step(i)], (i) => [side * outer[i]!, step(i)]],
      [pavement],
      (i) => (isPath(i) && isPath(i + 1) ? 0 : null),
      'road',
      (i, offset) => {
        const width = outer[i]! - edge[i]!
        const { from } = concreteSettings.tactile
        return [REACH - Math.abs(offset - side * edge[i]!), track.roadsideAt(i, side).isTown && width >= from ? width / 2 : 0, i * POINT_SPACING]
      },
    )

    // The ground as the lidar reads it, joined to the coarser terrain at the end.
    const ground = (k: number): Edge => (i) => {
      const heights = verges[i]!
      const offset = side * (outer[i]! + VERGE_STEPS[Math.min(k, heights.length)]!)
      if (k < heights.length) return [offset, heights[k]! / 100 + (side * outer[i]! - offset) * banks[i]!]
      const [x, y, z] = track.pointAt(i, offset, 0)
      return [offset, terrain.heightAt(x, z) - y]
    }
    const start = (i: number) => track.bedAt(i, side) ?? 0 // the ground passes below a bridge
    const isSteep = (i: number, strip: number) => {
      const rise = Math.abs((verges[i]![strip] ?? 0) - (verges[i]![strip - 1] ?? start(i) * 100))
      return rise > WALL_HEIGHT && rise / 100 > STEEP * (VERGE_STEPS[strip]! - (VERGE_STEPS[strip - 1] ?? 0))
    }
    // Next to a bridge, the steep ground is the bank of the stream, not a wall.
    const isBank = (i: number) => track.bridges.some(({ from, to }) => i > from - BANK_REACH && i < to + BANK_REACH)
    const walls = Array.from({ length: WALL_STRIPS }, (_, strip) => {
      const steep = points.map((_, i) => isSteep(i, strip))
      return steep.map((_, i) => {
        const near = steep.slice(Math.max(0, i - WALL_REACH), i + WALL_REACH + 1)
        return !isBank(i) && near.filter(Boolean).length * 2 > near.length
      })
    })
    addOutwards(
      [(i) => [side * outer[i]!, track.bedAt(i, side) ?? step(i)], ...VERGE_STEPS.map((_, k) => ground(k))],
      beside,
      (i, strip) => {
        if (!inTheOpen(i) || strip > Math.max(verges[i]!.length, verges[i + 1]!.length)) return null
        if (isOpen(i) && !(verges[i]!.length && verges[i + 1]!.length)) return null // another road or a car park is right there
        const isBridgeEnd = (track.bedAt(i, side) === null) !== (track.bedAt(i + 1, side) === null)
        const { drain, wall } = track.roadsideAt(i, side)
        if (isBridgeEnd && strip === 0) return materialOf('concrete')
        if (walls[strip]?.[i]) return materialOf(wall)
        // Not on a bridge, nor where cars drive in. Most gutters are on the edge of the asphalt.
        const hasDrain = strip === 0 && drain && track.bedAt(i, side) === null && !isPath(i) && !isOpen(i) && !track.hasGutter(i, side) && !track.isUnder(i)
        return hasDrain && verges[i]!.length > 1 && verges[i + 1]!.length > 1 ? materialOf(drain) : 0
      },
      'ground',
      (i, offset) => [REACH - Math.abs(offset - side * outer[i]!), SOIL_CODE[track.roadsideAt(i, side).soil], i * POINT_SPACING],
    )
  }

  const skids = findSkids(track)
  layers.push((start, end) => {
    const own = skids.filter(({ from }) => isWithin(from, start, end))
    return own.length ? new Mesh(createSkids(track, own), rubber) : null
  })
  for (const mark of track.marks) {
    if (mark.kind === 'melody') layers.push((start, end) => (isWithin(mark.at, start, end) ? new Mesh(createGrooves(track, mark), rubber) : null))
  }
  return layers
}

/** A line across the road at a point, between two offsets from its centre. */
function createStopLine(track: Track, at: number, from: number, to: number): BufferGeometry {
  const [dirX, dirZ] = track.directionAt(at)
  const [before, after] = [track.points[Math.max(0, at - 1)]!, track.points[Math.min(track.points.length - 1, at + 1)]!]
  const slope = (after[1] - before[1]) / Math.hypot(after[0] - before[0], after[2] - before[2])
  const positions = [from, to].flatMap((offset) =>
    [-MARKING.stop.width / 2, MARKING.stop.width / 2].flatMap((along) => {
      const [x, y, z] = track.pointAt(at, offset, 0.02)
      return [x + dirX * along, y + slope * along, z + dirZ * along]
    }),
  )
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setIndex([0, 2, 1, 1, 2, 3])
  geometry.computeVertexNormals()
  return geometry
}

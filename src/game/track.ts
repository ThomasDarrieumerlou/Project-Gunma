import { PLAIN, type Roadside, type Soil } from './roadsides.ts'
import type { VegetationLayout } from './vegetation.ts'
/** A time attack: part of a road, as road points. From the higher number to the lower one, the road is driven backwards. */
export interface Stage {
  id: string
  name: string
  road: number
  from: number
  to: number
}

/** A whole map, as written by scripts/build-map. */
export interface MapData {
  projection: Projection
  places: Place[]
  landmarks: Landmark[]
  /** The main road comes first. */
  roads: RoadData[]
  /** The time attacks. The first one belongs to the main road. */
  stages: Stage[]
  terrain: TerrainLayout
  vegetation: VegetationLayout
  water: Water[]
  /** Strips of water, as [x, z] on one side, [x, z] on the other, and the height. */
  streams: [ax: number, az: number, bx: number, bz: number, height: number][][]
  buildings: Building[]
  pavement: PavementData
  parkings: Parking[]
  guides: Guide[]
  /** Small roads that are not in the game. Only shown on the map, but for their first metres: `branches`. */
  paths: { kind: PathKind; points: [x: number, z: number][] }[]
  branches: Branch[]
  sights: Sights
}

/** The road of a time attack, whichever way it is driven. */
export const stagePoints = ({ roads }: Pick<MapData, 'roads'>, { road, from, to }: Stage): RoadData['points'] => roads[road]!.points.slice(Math.min(from, to), Math.max(from, to) + 1)

export type PathKind = 'road' | 'track' | 'path'

/** The first metres of a small road, from the edge of a road of the game outwards. */
export interface Branch {
  /** Where it leaves. */
  road: number
  at: number
  side: -1 | 1
  width: number
  surface: 'asphalt' | 'gravel'
  points: [x: number, z: number][]
}

/** What stands around the roads. Angles are radians, from the east to the south. */
export interface Sights {
  /** `angle`: where the power line goes. */
  pylons: { at: [x: number, z: number]; angle: number; height: number }[]
  /** Pylons joined by cables. */
  spans: [from: number, to: number][]
  /** Torii. `angle`: of the way that goes through, `width`: between the pillars. */
  gates: { at: [x: number, z: number]; angle: number; width: number; isStone: boolean }[]
  /** Waterfalls, from the top down. */
  falls: { points: [x: number, y: number, z: number][]; width: number }[]
  /** Rocks of the cliffs, `angle` along them. */
  cliffs: [x: number, z: number, angle: number][]
}

/** A place on a direction sign, in Japanese and in Latin letters. */
export interface GuidePlace {
  name: string
  latin: string
}

/**
 * A blue direction sign over the lane. Before a junction, `arms` tells where each way goes; after it, `places` tells how far they are.
 * Deduced from the roads: no open data gives these signs. `route` is the number of the road it stands on.
 */
export interface Guide {
  road: number
  at: number
  side: -1 | 1
  /** Who it is for, as for a sign. */
  facing: -1 | 1
  route: number | null
  arms?: { turn: 'left' | 'ahead' | 'right'; route: number | null; places: GuidePlace[] }[]
  places?: (GuidePlace & { km: number })[]
}

/** What is paved beside the roads: corners of junctions, car parks and the ways into them. */
export interface PavementData {
  /** Pieces of the surface. `triangles`: indices of points, three by three. */
  tiles: { points: [x: number, y: number, z: number][]; triangles: number[] }[]
  /** Its border where there is no road: unit direction outwards, metres to the ground around, and of these the sidewalk. */
  rims: [x: number, y: number, z: number, outX: number, outZ: number, width: number, walkway: number][][]
  /** Edge lines that turn from a road into another. */
  arcs: [x: number, y: number, z: number][][]
  /** Guard rails, one point per metre, with the paved side on their right. */
  rails: [x: number, y: number, z: number][][]
}

export interface Parking {
  name: string | null
  outline: [x: number, z: number][]
  /** Where its outline comes from: the map, or read on an aerial photo. */
  origin: 'mapped' | 'photo'
  /** Where its entrances come from. Null when none is known: it is closed. */
  access: 'mapped' | 'photo' | 'deduced' | null
  /** From the road inwards. */
  ways: [x: number, z: number][][]
  /** Deduced, with the usual Japanese sizes. */
  stalls: Stall[]
  /** The plot of a petrol station. Its outline starts with the side along the road. */
  isStation?: true
}

export interface Stall {
  /** Its middle. */
  at: [x: number, y: number, z: number]
  /** Radians, from the east to the south: where a car drives out. */
  angle: number
  width: number
  /** Back to back with another one. */
  isInner: boolean
  isDisabled: boolean
}

/** Where the map is on Earth: latitude = lat - z / metresPerLat, longitude = lon + x / metresPerLon. */
export interface Projection {
  lat: number
  lon: number
  metresPerLat: number
  metresPerLon: number
}

/** A named spot on a road, where a car can be sent. */
export interface Place {
  name: string
  /** As written on site, when `name` is a translation. */
  localName: string | null
  /** Index of the road in the map, and of its point. */
  road: number
  index: number
  /** The start or the finish of a time attack. A place can stand at the same spot. */
  isStageEnd?: boolean
}

export type LandmarkKind =
  | 'ropeway' | 'viewpoint' | 'bath' | 'shrine' | 'info' | 'museum' | 'sight' | 'hotel' | 'food' | 'shop' | 'fuel' | 'toilets' | 'park' | 'peak' | 'waterfall'

/** Something to see near the roads. Only shown on the map. `road` and `index`: the closest road point. */
export interface Landmark extends Omit<Place, 'name'> {
  kind: LandmarkKind
  name: string | null
  at: [x: number, z: number]
}

export interface Water {
  /** Height of the surface. */
  level: number
  /** Rows of grid squares under water, as [row, first column, column after the last]. */
  strips: [row: number, from: number, to: number][]
}

export interface Building {
  outline: [x: number, z: number][]
  /** Height of the lowest corner. */
  ground: number
  height: number
  /** Concrete or steel, rather than wood. */
  solid: boolean
}

export interface RoadData {
  /** Name of the road from each point on. */
  names: { from: number; name: string }[]
  points: [x: number, y: number, z: number][]
  /** At each point: from the middle of the road to its edge, without the bays. */
  halfWidths: number[]
  /** At each point: rise per metre towards the right of the road. */
  banks: number[]
  /** At each point: 1 or more. */
  lanes: number[]
  /** At each point: lanes going from start to end. They are on the left. */
  lanesAhead: number[]
  /** At each point: what a lane measures on this section of the road. */
  laneWidths: number[]
  /** At each point: metres between the two edge lines, wider in bends and where a lane is added. The rest is shoulder. */
  carriageways: number[]
  bays: Bay[]
  sidewalks: Sidewalk[]
  /** Stretches with a gutter along the edge. */
  gutters: RoadSide[]
  /** What lies beyond the edges. Covers both sides from end to end. */
  roadsides: Roadside[]
  /** At each point: the ground at each of VERGE_STEPS, in centimetres above the edge. Shorter where another road is close. */
  verges: { left: number[][]; right: number[][] }
  rails: Rail[]
  /** Stretches where a building stands right beside the road. */
  walls: RoadSide[]
  tunnels: Tunnel[]
  bridges: Bridge[]
  /** Stretches where the edge opens on another road or a car park. */
  mouths: RoadSide[]
  /** Stretches without an edge line, at junctions. */
  openLines: RoadSide[]
  /** Stretches lying on the surface of another road, which keeps its own markings. */
  under: { from: number; to: number }[]
  links: Link[]
  signs: Sign[]
  lamps: Lamp[]
  /** Small posts with a reflector, where there is no rail. */
  delineators: { at: number; side: -1 | 1 }[]
  /** Points where people cross. */
  crossings: number[]
  /** Where cars must stop: 1, the ones going from start to end; -1, the others. */
  stopLines: { at: number; facing: -1 | 1 }[]
  /** Painted on the lanes. */
  marks: Mark[]
  /** Stretches where the line between the two directions must not be crossed. */
  noOvertaking: { from: number; to: number }[]
}

type Turn = 'left' | 'right'

/** A road sign, beside the road. */
export interface Sign {
  at: number
  side: -1 | 1
  /** Who it is for: 1, cars going from start to end; -1, the others. */
  facing: -1 | 1
  /** `limit-` is followed by km/h. For bends, the direction of the first one. */
  kind: 'stop' | 'parking' | 'bus-stop' | 'no-parking' | 'disabled' | `limit-${number}` | `${'bend' | 'double-bend' | 'winding' | 'chevron'}-${Turn}`
  /** An official rule, something on the map, deduced from the shape of the road, or deduced from a car park. */
  reason: 'official' | 'mapped' | 'bend' | 'deduced'
  /** Where it stands, when it is not beside the road. `angle` is where it looks to, as for a stall. */
  place?: { at: [x: number, y: number, z: number]; angle: number }
}

/** The ways an arrow shows: straight on, left, right. */
type Turns = 's' | 'l' | 'r' | 'sl' | 'sr' | 'lr' | 'slr'
/** `ahead-` announces an `arrow-`. `limit-` is followed by km/h. A cross has a bar towards each street. */
export type MarkKind = 'stop' | 'crossing-ahead' | 'slow' | 'bar' | 'grip' | 'melody' | 'cover' | 'cross' | 'cross-l' | 'cross-r' | `limit-${number}` | `${'arrow' | 'ahead'}-${Turns}`

/** Something painted on a lane, for those who drive on it. Its drawing is in groundMarks.ts. */
export interface Mark {
  /** Its far end, for the driver. */
  at: number
  /** 1, cars going from start to end; -1, the others. */
  facing: -1 | 1
  /** From the left of the driver, 0 first. Null: in the middle of the road. */
  lane: number | null
  /** Metres to the right of there. */
  shift?: number
  kind: MarkKind
  /** An official rule, something on the map, or what Japan paints at such a place. */
  reason: 'official' | 'mapped' | 'deduced'
}

/** A street lamp, beside the road. Deduced: no open data gives them. */
export interface Lamp {
  at: number
  side: -1 | 1
  reason: 'crossing' | 'junction' | 'town'
}

/** Part of one side of a road, by its first and last points. -1 is the left, 1 the right. */
export interface RoadSide {
  from: number
  to: number
  side: -1 | 1
}

/** A spot shared with another road, or with another part of the same one. */
export interface Link {
  at: number
  /** Index of the other road in the map, and of its point. */
  road: number
  index: number
}

/** Steel plate, steel cables, tubes, a low concrete wall, or the railing of a bridge. */
export type RailKind = 'beam' | 'cable' | 'pipe' | 'concrete' | 'parapet'

/** A guard rail along one side of the road. */
export interface Rail extends RoadSide {
  /** Between the lanes and a bay, instead of behind the bay. */
  inner: boolean
  /** Mapped, or deduced where the map says nothing. */
  reason: 'mapped' | 'bridge' | 'tunnel' | 'drop' | 'bend'
  kind: RailKind
}

/** A paved strip beside the lanes where a car can stop. */
export interface Bay {
  /** First road point. The strip goes on for one point per width. */
  from: number
  /** -1 on the left, 1 on the right. */
  side: -1 | 1
  kind: 'lay-by' | 'bus-stop' | 'parking'
  /** Metres added to the road at each point. */
  widths: number[]
}

/** Raised strip along the edge, for people on foot. */
export interface Sidewalk {
  /** First road point. The strip goes on for one point per width. */
  from: number
  side: -1 | 1
  widths: number[]
}

export interface Tunnel {
  /** First and last road points inside. */
  from: number
  to: number
  /** Free height above the road, in metres. */
  clearance: number
}

export interface Bridge {
  /** First and last road points of the deck. Beyond them, the road lies on the ground. */
  from: number
  to: number
  /** Of the deck and its beams, in metres. */
  thickness: number
  /** At each point: height of the ground below, at five spots from the left edge to the right one. */
  bed: number[][]
}

export interface TerrainLayout {
  cols: number
  rows: number
  cell: number
  originX: number
  originZ: number
  minY: number
  scaleY: number
  /** Grid squares left open where a tunnel passes, as row * cols + col. */
  holes: number[]
  /** Numbers of the blocks that have a file, line after line: those within sight of a road. See blocks.ts. */
  blocks?: number[]
}

/** Where a position falls on the road. */
export interface RoadPosition {
  track: Track
  /** Index of the road segment, to pass back as the next hint. */
  index: number
  /** Metres from the start. */
  distance: number
  /** Metres beyond the first or last point, 0 along the road. */
  past: number
  /** Metres from the centre line, positive to the right. */
  lateral: number
  /** Height of the road surface at this very position. */
  height: number
  /** Metres from the centre line to where a car is stopped on each side: guard rail, or end of the grass. */
  left: number
  right: number
  /** Off anything paved. */
  onGrass: boolean
  /** What covers the ground on this side of the road. */
  soil: Soil
  /** Beside the road: on the grass, or on a car park. */
  isBeside: boolean
  /** Rise per metre towards the right. */
  bank: number
  /** Rise per metre travelled forwards. */
  slope: number
  /** Unit horizontal direction of the road. */
  dirX: number
  dirZ: number
}

/** Metres between road points. Also read by scripts/build-map. */
export const POINT_SPACING = 1

/** Paved strip outside the edges, where the guard rails stand, in metres. */
export const SHOULDER = 0.4

/** Metres beyond the paved strip where the ground is known. At the step after the last height, the terrain takes over. */
export const VERGE_STEPS = [0.5, 1.5, 2.5, 4, 6, 8]

/** Height of a sidewalk above the road, in metres. */
export const KERB = 0.15
/** Its face leans by this much, as real ones do: a wheel climbs it. */
export const KERB_FACE = 0.06

/** Metres from the centre line to the edge of the road on each side, bays included. */
export function roadEdges({ halfWidths, bays }: Pick<RoadData, 'halfWidths' | 'bays'>) {
  const left = [...halfWidths]
  const right = [...halfWidths]
  for (const { from, side, widths } of bays) {
    const edge = side < 0 ? left : right
    widths.forEach((width, k) => (edge[from + k] = halfWidths[from + k]! + width))
  }
  return { left, right }
}

/** Metres from the centre line to where the ground begins: after the shoulder, or the sidewalk. */
export function pavedEdges(road: Pick<RoadData, 'halfWidths' | 'bays' | 'sidewalks'>) {
  const { left, right } = roadEdges(road)
  const paved = { left: left.map((edge) => edge + SHOULDER), right: right.map((edge) => edge + SHOULDER) }
  for (const { from, side, widths } of road.sidewalks) {
    const [edge, outer] = side < 0 ? [left, paved.left] : [right, paved.right]
    widths.forEach((width, k) => (outer[from + k] = edge[from + k]! + Math.max(SHOULDER, width)))
  }
  return paved
}

const pointsOf = (stretches: { from: number; to: number }[]) =>
  new Set(stretches.flatMap(({ from, to }) => Array.from({ length: to - from + 1 }, (_, k) => from + k)))

const POLE = 0.4 // from the paved strip to the signs and lamps, as in scripts/build-map
const CROSSING = 2 / POINT_SPACING // half the length of a crossing, in road points

const GRASS = 2.5 // strip open to cars where there is no guard rail
// Sideways metres per metre: a rail pushes cars back progressively.
const RAIL_ENTRY = 0.2
const BAY_ENTRY = 0.5

const WALL_GAP = 0.3 // free space left in front of a building
const STEP = 0.5 // metres up or down that stop a car on the grass

const SEARCH_RADIUS = 12 / POINT_SPACING

export class Track {
  readonly points: RoadData['points']
  readonly halfWidths: number[]
  readonly banks: number[]
  readonly lanes: number[]
  readonly lanesAhead: number[]
  readonly laneWidths: number[]
  readonly carriageways: number[]
  readonly bays: Bay[]
  /** Distance from the centre line to the edges, bays included. */
  readonly left: number[]
  readonly right: number[]
  /** Distance from the centre line to where the ground begins, sidewalks included. */
  readonly leftPaved: number[]
  readonly rightPaved: number[]
  readonly verges: RoadData['verges']
  private readonly gutters: { left: Set<number>; right: Set<number> }
  private readonly roadsides: { left: Roadside[]; right: Roadside[] }
  private readonly sidewalks: { left: Set<number>; right: Set<number> }
  /** At each point: distance from the centre line to the guard rail, or null without one. */
  readonly leftRail: (number | null)[]
  readonly rightRail: (number | null)[]
  private readonly rails: Rail[]
  private readonly leftLimit: number[]
  private readonly rightLimit: number[]
  readonly tunnels: Tunnel[]
  readonly bridges: Bridge[]
  readonly links: Link[]
  readonly signs: Sign[]
  readonly lamps: Lamp[]
  readonly delineators: RoadData['delineators']
  readonly crossings: number[]
  readonly stopLines: RoadData['stopLines']
  readonly marks: Mark[]
  private readonly noOvertaking: Set<number>
  readonly length: number
  private readonly names: RoadData['names']
  private readonly mouths: { left: Set<number>; right: Set<number> }
  private readonly openLines: { left: Set<number>; right: Set<number> }
  private readonly under: Set<number>
  private readonly distances: number[] = [0]

  constructor(data: RoadData) {
    if (data.points.length < 2) throw new Error('A track needs at least two points')
    for (const values of [data.halfWidths, data.banks, data.lanes, data.lanesAhead, data.laneWidths, data.carriageways]) {
      if (values.length !== data.points.length) throw new Error('Track data must have one value per point')
    }
    this.points = data.points
    this.halfWidths = data.halfWidths
    this.banks = data.banks
    this.lanes = data.lanes
    this.lanesAhead = data.lanesAhead
    this.laneWidths = data.laneWidths
    this.carriageways = data.carriageways
    this.bays = data.bays
    this.tunnels = data.tunnels
    this.bridges = data.bridges
    this.links = data.links
    this.signs = data.signs
    this.lamps = data.lamps
    this.delineators = data.delineators
    this.rails = data.rails
    this.crossings = data.crossings
    this.stopLines = data.stopLines
    this.marks = data.marks
    this.noOvertaking = pointsOf(data.noOvertaking)
    this.names = data.names
    this.under = pointsOf(data.under)
    const onSide = (sides: RoadSide[], side: RoadSide['side']) => pointsOf(sides.filter((s) => s.side === side))
    this.mouths = { left: onSide(data.mouths, -1), right: onSide(data.mouths, 1) }
    this.openLines = { left: onSide(data.openLines, -1), right: onSide(data.openLines, 1) }
    const { left, right } = roadEdges(data)
    this.left = left
    this.right = right
    const paved = pavedEdges(data)
    this.leftPaved = paved.left
    this.rightPaved = paved.right
    this.verges = data.verges
    this.gutters = { left: onSide(data.gutters, -1), right: onSide(data.gutters, 1) }
    const spread = (side: RoadSide['side']) =>
      data.roadsides.filter((stretch) => stretch.side === side).flatMap((stretch) => new Array<Roadside>(stretch.to - stretch.from + 1).fill(stretch))
    this.roadsides = { left: spread(-1), right: spread(1) }
    const sidewalks = data.sidewalks.map(({ from, side, widths }) => ({ from, to: from + widths.length - 1, side }))
    this.sidewalks = { left: onSide(sidewalks, -1), right: onSide(sidewalks, 1) }
    this.leftRail = this.placeRails(data.rails, -1)
    this.rightRail = this.placeRails(data.rails, 1)
    this.leftLimit = this.findLimits(left, paved.left, data.verges.left, this.leftRail, onSide(data.walls, -1))
    this.rightLimit = this.findLimits(right, paved.right, data.verges.right, this.rightRail, onSide(data.walls, 1))
    for (let i = 1; i < this.points.length; i++) {
      const [ax, , az] = this.points[i - 1]!
      const [bx, , bz] = this.points[i]!
      this.distances.push(this.distances[i - 1]! + Math.hypot(bx - ax, bz - az))
    }
    this.length = this.distances.at(-1)!
  }

  private placeRails(rails: Rail[], side: RoadSide['side']): (number | null)[] {
    const edge = side < 0 ? this.left : this.right
    const placed: (number | null)[] = edge.map(() => null)
    for (const rail of rails) {
      if (rail.side !== side) continue
      for (let i = rail.from; i <= rail.to; i++) placed[i] = rail.inner ? this.halfWidths[i]! : edge[i]!
    }
    return placed
  }

  /** At each point: the kind of rail on a side, or null. */
  railKinds(side: RoadSide['side']): (RailKind | null)[] {
    const kinds: (RailKind | null)[] = this.points.map(() => null)
    for (const rail of this.rails) if (rail.side === side) kinds.fill(rail.kind, rail.from, rail.to + 1)
    return kinds
  }

  private findLimits(edge: number[], paved: number[], verge: number[][], rail: (number | null)[], walls: Set<number>): number[] {
    // Room beyond the edge: the sidewalk and some grass up to a bank or a drop, nothing behind a rail, less than nothing when the rail closes a bay.
    const room = edge.map((width, i) => {
      if (rail[i] != null) return rail[i]! - width
      if (this.isInTunnel(i)) return 0
      if (walls.has(i)) return WALL_GAP
      const step = verge[i]!.findIndex((height) => Math.abs(height) > STEP * 100)
      const flat = step < 0 ? GRASS : (VERGE_STEPS[step - 1] ?? 0)
      return paved[i]! - width + Math.min(GRASS - SHOULDER, flat)
    })
    const next = (value: number) => value + (value < 0 ? BAY_ENTRY : RAIL_ENTRY) * POINT_SPACING
    for (let i = 1; i < room.length; i++) room[i] = Math.min(room[i]!, next(room[i - 1]!))
    for (let i = room.length - 2; i >= 0; i--) room[i] = Math.min(room[i]!, next(room[i + 1]!))
    return edge.map((width, i) => width + room[i]!)
  }

  /**
   * Projects a position onto the road. The search stays close to `hint`, so a car in a hairpin
   * never jumps to the other leg of the bend.
   */
  locate(x: number, z: number, hint: number, radius = SEARCH_RADIUS): RoadPosition {
    const last = this.points.length - 2
    const from = Math.max(0, hint - radius)
    const to = Math.min(last, hint + radius)
    let index = from
    let along = 0
    let best = Infinity
    for (let i = from; i <= to; i++) {
      const [ax, , az] = this.points[i]!
      const [bx, , bz] = this.points[i + 1]!
      const dx = bx - ax
      const dz = bz - az
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)))
      const gap = Math.hypot(x - ax - t * dx, z - az - t * dz)
      if (gap < best) {
        best = gap
        index = i
        along = t
      }
    }
    const [ax, ay, az] = this.points[index]!
    const [bx, by, bz] = this.points[index + 1]!
    const size = Math.hypot(bx - ax, bz - az)
    const dirX = (bx - ax) / size
    const dirZ = (bz - az) / size
    const mix = (values: number[]) => values[index]! + along * (values[index + 1]! - values[index]!)
    const reached = (x - ax) * dirX + (z - az) * dirZ
    const isBefore = index === 0 && reached < 0
    const isAfter = index === last && reached > size
    const lateral = (x - ax) * -dirZ + (z - az) * dirX
    const bank = mix(this.banks)
    const side = lateral < 0 ? -1 : 1
    const paved = mix(side < 0 ? this.leftPaved : this.rightPaved)
    const beyond = Math.abs(lateral) - paved
    const nearest = along < 0.5 ? index : index + 1
    const isRaised = this.isSidewalk(nearest, side) && !this.isMouth(nearest, side) && Math.abs(lateral) > mix(side < 0 ? this.left : this.right)
    return {
      track: this,
      index,
      past: isBefore ? -reached : isAfter ? reached - size : 0,
      distance: this.distances[index]! + along * size,
      lateral,
      height:
        ay + along * (by - ay) + Math.min(paved, Math.max(-paved, lateral)) * bank +
        (beyond > 0 ? this.vergeAt(nearest, side, beyond) : isRaised ? KERB : 0),
      left: mix(this.leftLimit),
      right: mix(this.rightLimit),
      onGrass: beyond > 0,
      soil: this.roadsideAt(nearest, side).soil,
      isBeside: beyond > 0,
      bank,
      slope: (by - ay) / size,
      dirX,
      dirZ,
    }
  }

  /** Whether the edge line stops there, for another road. */
  hasOpenLine(index: number, side: RoadSide['side']): boolean {
    return (side < 0 ? this.openLines.left : this.openLines.right).has(index)
  }

  /** Whether the edge opens on another road or a car park there. */
  isMouth(index: number, side: RoadSide['side']): boolean {
    return (side < 0 ? this.mouths.left : this.mouths.right).has(index)
  }

  isSidewalk(index: number, side: RoadSide['side']): boolean {
    return (side < 0 ? this.sidewalks.left : this.sidewalks.right).has(index)
  }

  roadsideAt(index: number, side: RoadSide['side']): Omit<Roadside, keyof RoadSide> {
    return (side < 0 ? this.roadsides.left : this.roadsides.right)[index] ?? PLAIN
  }

  /** Along the asphalt: an official one, or at the foot of a slope, where cars can reach it. */
  hasGutter(index: number, side: RoadSide['side']): boolean {
    if ((side < 0 ? this.gutters.left : this.gutters.right).has(index)) return true
    if (this.roadsideAt(index, side).drain !== 'gutter' || this.isSidewalk(index, side) || this.isUnder(index) || this.isInTunnel(index)) return false
    return (side < 0 ? this.leftRail : this.rightRail)[index] == null && this.bedAt(index, side) === null
  }

  /** Metres of the ground above the edge of the road, a little beyond it. */
  private vergeAt(index: number, side: RoadSide['side'], beyond: number): number {
    const heights = (side < 0 ? this.verges.left : this.verges.right)[index]!
    let [from, below] = [0, 0]
    for (const [k, height] of heights.entries()) {
      const step = VERGE_STEPS[k]!
      if (beyond < step) return (below + ((height - below) * (beyond - from)) / (step - from)) / 100
      ;[from, below] = [step, height]
    }
    return below / 100
  }

  /** Whether the road lies on another one there. */
  isUnder(index: number): boolean {
    return this.under.has(index)
  }

  /** Whether the road between this point and the next is a pedestrian crossing. `margin` widens it, in points. */
  isCrossing(index: number, margin = 0): boolean {
    return this.crossings.some((at) => index >= at - CROSSING - margin && index < at + CROSSING + margin)
  }

  canOvertake(index: number): boolean {
    return !this.noOvertaking.has(index)
  }

  /** Unit horizontal direction of the road at a point. */
  directionAt(index: number): [x: number, z: number] {
    const [ax, , az] = this.points[Math.max(0, index - 1)]!
    const [bx, , bz] = this.points[Math.min(this.points.length - 1, index + 1)]!
    const size = Math.hypot(bx - ax, bz - az)
    return [(bx - ax) / size, (bz - az) / size]
  }

  /** Where a pole stands beside the road: on the ground, or on the edge of a bridge or a drop. */
  standAt(index: number, side: RoadSide['side']): [x: number, y: number, z: number] {
    const paved = (side < 0 ? this.leftPaved : this.rightPaved)[index]!
    const [x, , z] = this.pointAt(index, side * (paved + POLE), 0)
    return [x, this.pointAt(index, side * paved, 0)[1] + Math.max(0, this.vergeAt(index, side, POLE)), z]
  }

  /** The road or the ground beside it, seen from the road point `from`. Null further than it is known: the terrain takes over. */
  groundBeside(x: number, z: number, from: number): { height: number; index: number; isPaved: boolean } | null {
    const { index, lateral, height, past } = this.locate(x, z, from)
    const [paved, heights] = lateral < 0 ? [this.leftPaved, this.verges.left] : [this.rightPaved, this.verges.right]
    const known = VERGE_STEPS[heights[index]!.length - 1] ?? 0
    const beyond = Math.abs(lateral) - paved[index]!
    return past > 0 || beyond > known ? null : { height, index, isPaved: beyond <= 0 }
  }

  nameAt(index: number): string {
    return this.names.findLast(({ from }) => from <= index)?.name ?? ''
  }

  isInTunnel(index: number): boolean {
    return this.tunnels.some(({ from, to }) => index >= from && index <= to)
  }

  /** Ground below the edge of a bridge, in metres above that edge: a negative number. Null where there is no bridge. */
  bedAt(index: number, side: RoadSide['side']): number | null {
    const bridge = this.bridges.find(({ from, to }) => index >= from && index <= to)
    if (!bridge) return null
    const heights = bridge.bed[index - bridge.from]!
    const edge = side * (side < 0 ? this.leftPaved : this.rightPaved)[index]!
    return (side < 0 ? heights[0]! : heights.at(-1)!) - this.points[index]![1] - edge * this.banks[index]!
  }

  /** World position of a spot on the road: metres to the right of the centre, metres above the surface. */
  pointAt(index: number, offset: number, height: number): [x: number, y: number, z: number] {
    const [ax, , az] = this.points[Math.max(0, index - 1)]!
    const [bx, , bz] = this.points[Math.min(this.points.length - 1, index + 1)]!
    const [x, y, z] = this.points[index]!
    const across = offset / Math.hypot(bx - ax, bz - az)
    return [x - (bz - az) * across, y + offset * this.banks[index]! + height, z + (bx - ax) * across]
  }

  /** Metres from the start to a road point. */
  distanceAt(index: number): number {
    return this.distances[index]!
  }

  /** Index of the road segment at a given distance from the start. */
  indexAt(distance: number): number {
    const next = this.distances.findIndex((d) => d > distance)
    return next === -1 ? this.points.length - 2 : Math.max(0, next - 1)
  }
}

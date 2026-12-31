import type { RailKind } from '../track'

/** How a kind of guard rail takes a hit, and what it looks like. Sizes in metres. */
export interface RailSpec {
  /** Speed towards the rail, in m/s, below which it holds without a mark. Infinity: it never moves. */
  holds: number
  /** Newtons with which it resists while it bends. Higher: it bends less, stops the car sooner and breaks later. */
  force: number
  /** Metres it can be pushed out before it breaks. */
  breaks: number
  /** Metres that bend on each side of the hit. */
  reach: number
  /** Metres lost in height per metre pushed. */
  drop: number
  /** Lines of its section, each one drawn along the road: [away from the road, height]. */
  section: [out: number, height: number][][]
  color: number
  /** `every`: a divisor of 4. `out`: from the front of the rail. */
  post: { every: number; out: number; width: number; height: number; color: number } | null
  /** Where it stops: a plate curved away from the road, or a block that holds the cables. */
  tip: 'plate' | 'block' | null
  /** What a broken piece of 4 m looks like, and its kilograms. */
  piece: { height: number; thickness: number; mass: number }
}

/** Four sides are enough for a tube seen from a car. */
const tube = (out: number, height: number, radius: number): [number, number][] =>
  [[0, 1], [-1, 0], [0, -1], [1, 0], [0, 1]].map(([x, y]) => [out + x! * radius, height + y! * radius])

const WHITE = 0xc9cdca
const STEEL = 0x9aa3a8
const BROWN = 0x54402f // the colour towns choose to spare the view

export const railSpecs: Record<RailKind, RailSpec> = {
  // A car of 1500 kg goes through from about 35 km/h straight into it, or 100 km/h at 20 degrees.
  beam: {
    holds: 3, force: 90_000, breaks: 0.8, reach: 5, drop: 0.25,
    section: [[[0.03, 0.43], [-0.04, 0.5], [0.03, 0.605], [-0.04, 0.71], [0.03, 0.78]]],
    color: WHITE,
    post: { every: 4, out: 0.1, width: 0.11, height: 0.82, color: WHITE },
    tip: 'plate',
    piece: { height: 0.33, thickness: 0.08, mass: 50 },
  },
  // Soft and long: it gives way a lot, and holds the car longer.
  cable: {
    holds: 2, force: 45_000, breaks: 2, reach: 12, drop: 0.05,
    section: [0.4, 0.51, 0.62, 0.73, 0.84].map((height) => tube(0, height, 0.014)),
    color: STEEL,
    post: { every: 4, out: 0.06, width: 0.1, height: 0.92, color: WHITE },
    tip: 'block',
    piece: { height: 0.04, thickness: 0.04, mass: 12 },
  },
  pipe: {
    holds: 3, force: 75_000, breaks: 0.7, reach: 4, drop: 0.25,
    section: [0.4, 0.6, 0.8].map((height) => tube(0, height, 0.032)),
    color: BROWN,
    post: { every: 2, out: 0.08, width: 0.08, height: 0.86, color: BROWN },
    tip: null,
    piece: { height: 0.08, thickness: 0.08, mass: 20 },
  },
  /** Solid as a wall. */
  concrete: {
    holds: Infinity, force: 0, breaks: Infinity, reach: 2, drop: 0,
    section: [[[-0.1, -0.05], [-0.06, 0.2], [0.02, 0.8], [0.2, 0.8], [0.28, -0.05]]],
    color: 0x86877f,
    post: null,
    tip: null,
    piece: { height: 0.4, thickness: 0.2, mass: 100 },
  },
  /** Along a bridge. */
  parapet: {
    holds: 5, force: 200_000, breaks: 0.6, reach: 4, drop: 0.2,
    section: [[[-0.05, -0.05], [-0.05, 0.25], [0.25, 0.25], [0.25, -0.05]], ...[0.5, 0.75].map((height) => tube(0.05, height, 0.035)), tube(0.05, 1.05, 0.055)],
    color: STEEL,
    post: { every: 2, out: 0.12, width: 0.1, height: 1.05, color: STEEL },
    tip: null,
    piece: { height: 0.11, thickness: 0.11, mass: 40 },
  },
}

/** Broken pieces kept on the ground. Beyond, the oldest one goes. */
export const MAX_DEBRIS = 20
/** Metres between two reflectors on top of the posts. */
export const REFLECTORS = 20

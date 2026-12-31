/**
 * Japanese sizes, in metres. Read by scripts/build-map, which lays the lanes, and by the game, which paints them.
 * Lanes: road structure ordinance (道路構造令). Lines: circular of 1974 on painted lines (区画線の設置様式について).
 */

/** What a lane can measure, widest first, with the shoulder that goes with it. */
export const LANES = [
  { width: 3.5, shoulder: 0.75 },
  { width: 3.25, shoulder: 0.75 },
  { width: 3, shoulder: 0.5 },
  { width: 2.75, shoulder: 0.25 },
  { width: 2.5, shoulder: 0.25 }, // older roads, too narrow for the standard
]
/** Lane of a road with a single one, at most. */
export const SINGLE_LANE = 4
/** Always left between the edge line and the edge of the road. */
export const LEAST_SHOULDER = 0.25
/** Two lanes and a centre line from this width on. */
export const TWO_LANES_FROM = 5.5
/** Length over which a lane appears or goes away. */
export const TAPER = 30
/** Sideways metres per metre: how fast an edge or a line may move away from the centre. */
export const EDGE_SLOPE = 0.1
export const LINE_SLOPE = 0.05

/** Long vehicles cut the corner: a lane is built wider in a bend, by about length² / 2 radius. Nothing beyond 150 m. */
export const bendWidening = (curvature: number): number => (curvature < 1 / 150 ? 0 : Math.min(2.25, 32 * (curvature - 1 / 150)))

/** Painted lines: `width`, then `dash` and `gap` along the road. */
export const MARKING = {
  centre: { width: 0.15, dash: 5, gap: 5 },
  noOvertaking: { width: 0.15 },
  /** Between two lanes going the same way. */
  lane: { width: 0.15, dash: 6, gap: 9 },
  edge: { width: 0.15 },
  /** The edge line along a place to stop. */
  bay: { width: 0.15, dash: 2, gap: 2 },
  stop: { width: 0.45 },
  /** Bars and gaps of a pedestrian crossing. */
  crossing: { width: 0.45 },
  /** Hatching where the asphalt is wider than the lanes: what it needs, then its stripes. A long wide edge gets it in bends only. */
  zebra: { room: 1.6, shortest: 12, longest: 150, radius: 120, stripe: 0.45, gap: 1, margin: 0.3 },
  /** A road with one lane has edge lines when this lane is at least this wide. */
  edgesFrom: 3.5,
  /** A lane that appears is painted once it is this wide. */
  laneFrom: 2.4,
}

/** Where things are painted on the lanes, in metres (交通規制基準). Their drawings are in groundMarks.ts. */
export const GROUND = {
  /** From the stop line to the 止まれ. */
  stop: 2,
  /** From a crossing without lights to the first diamond, then to the second. */
  crossing: { first: 30, apart: 15 },
  /** From the edge of a junction to the arrows, then to the ones that announce them. */
  arrow: { before: 6, apart: 30 },
  /** From where a speed limit starts, then between two of them. */
  limit: { after: 25, every: 500 },
  /** Bars before a hairpin: from the bend, and how many times 6 m. */
  slow: { before: 10, count: 4 },
  /** Lines across the lane, closer and closer, further out: from the bend, metres between them, and the free road before it. */
  bars: { before: 42, gaps: [2, 2, 3, 3, 4, 4, 5, 5, 6, 6], after: 120 },
  /** Red bands down a hairpin: one every so many metres, from `before` the bend, if it is that long and drops that much per metre. */
  grip: { every: 3, before: 6, shortest: 25, slope: 0.04 },
}

/** Arc between the edges of two roads that meet, in metres. */
export const CORNER = {
  /** Between two roads with two lanes. */
  wide: 6,
  /** With a street of one lane. */
  narrow: 5,
  /** At the tip of a sharp junction. */
  least: 0.5,
  /** Longest stretch of edge that an arc may replace. */
  length: 10,
}

/** Car parks (駐車場設計・施工指針). */
export const PARKING = {
  stall: { width: 2.5, length: 5 },
  /** Wider, for a wheelchair. */
  disabledWidth: 3.5,
  /** One of them for this many stalls, from the first `disabledFrom`. */
  disabledEvery: 50,
  disabledFrom: 20,
  /** Free space in front of a stall. */
  aisle: 5.5,
  /** Between a stall and the edge of the car park. */
  margin: 0.3,
  /** Of an entrance. */
  entrance: 6,
  entranceCorner: 3,
  line: 0.15,
}

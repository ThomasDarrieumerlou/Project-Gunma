/** Light things that lie or stand on the roads: what a storm leaves, and what road works need. A car knocks them away. */
export type ClutterKind = 'branch' | 'stone' | 'rock' | 'cone' | 'barricade' | 'arrow' | 'notice'

interface ClutterSpec {
  /** kg. What a car loses of its speed comes from there. */
  mass: number
  /** Metres: how wide it is for a car, and the height of its middle, standing then lying. */
  radius: number
  middle: number
  lying: number
  /** So low that only a wheel touches it. */
  isLow: boolean
  /** Hollow plastic, or wood and stone. */
  sound: 'plastic' | 'crack'
  /** How hard it is felt, 0 to 1. */
  felt: number
  /** How far it flies: 1 goes as fast as the car. */
  flies: number
  /** Metres from which it is too small to be drawn. */
  reach: number
}

export const clutterKinds: Record<ClutterKind, ClutterSpec> = {
  branch: { mass: 4, radius: 0.55, middle: 0.06, lying: 0.06, isLow: true, sound: 'crack', felt: 0.45, flies: 0.3, reach: 180 },
  stone: { mass: 5, radius: 0.12, middle: 0.07, lying: 0.07, isLow: true, sound: 'crack', felt: 0.6, flies: 0.4, reach: 120 },
  rock: { mass: 45, radius: 0.3, middle: 0.2, lying: 0.2, isLow: false, sound: 'crack', felt: 1, flies: 0.5, reach: 220 },
  cone: { mass: 3, radius: 0.18, middle: 0.35, lying: 0.17, isLow: false, sound: 'plastic', felt: 0.35, flies: 0.9, reach: 260 },
  barricade: { mass: 9, radius: 0.6, middle: 0.45, lying: 0.1, isLow: false, sound: 'plastic', felt: 0.6, flies: 0.75, reach: 320 },
  arrow: { mass: 18, radius: 0.6, middle: 0.8, lying: 0.12, isLow: false, sound: 'plastic', felt: 0.8, flies: 0.6, reach: 400 },
  notice: { mass: 8, radius: 0.35, middle: 0.7, lying: 0.08, isLow: false, sound: 'plastic', felt: 0.5, flies: 0.7, reach: 400 },
}

/** What falls on the roads in the worst storm. How much of it is there: `debris`, in weather/settings.ts. */
export const stormSettings = {
  /** Metres between two places where something may lie. */
  every: 20,
  /** Share of these places with a branch in a thick wood, and with stones at the foot of a steep slope. */
  branches: 0.45,
  stones: 0.4,
  /** Share of the stones that are big, and stay on the side of the road. */
  rocks: 0.18,
  /** Metres: a big stone never falls on a road narrower than that. */
  room: 4.5,
  /** Centimetres that a slope climbs in 2.5 m, from which it lets stones go. */
  steep: 130,
  /** Metres around the car where nothing appears nor goes away. */
  hidden: 90,
}

/** Road works: one lane is closed. Metres. */
export const worksSettings = {
  /** From one to the next, at least and at most, along the same road. */
  every: [1800, 4200] as const,
  /** Closed lane between its two ends, where the cones cross it in `taper` metres. */
  length: [30, 60] as const,
  taper: 12,
  cones: 4,
  /** The notice, before the first cone. */
  notice: 60,
  /** Straightest and widest enough: radius of the bends, width between the edge lines. */
  radius: 70,
  width: 5,
  /** From a junction. */
  junction: 70,
  /** Flashes per second. */
  blinks: 0.8,
}

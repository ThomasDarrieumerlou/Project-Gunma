/** What the small things of a road do to a car. How they look is in scenery/surfaceSettings.ts. */
export const roadDetails = {
  /** Rough red asphalt: share of grip it adds, dry then wet. */
  coating: { dry: 0.06, wet: 0.25 },

  /** How much a wheel feels what it rolls over, 0 to 1. */
  bumps: { bar: 1, joint: 0.8, cover: 0.6, seam: 0.35 },

  /** Iron lids of the sewers, in the streets of a town. Metres. */
  covers: { every: [25, 70] as const, radius: 0.32, aside: 0.8 },

  /**
   * Grooves cut across the lane, that sing under the wheels. The closer they are, the higher the note: at `speed` (km/h) the tune is
   * right, faster it is higher and quicker. `beat` and `gap` are metres: of a beat, and of plain road between two notes.
   */
  melody: { speed: 50, beat: 6.5, rounds: 2, gap: 0.4, after: 2 },

  /**
   * A wheel in the gutter on the inside of a bend holds the car. `from` and `to`: metres from the edge of the road. `depth`: metres.
   * `hold`: share of cornering it adds, from the first speed and whole at the second (m/s). `edge`: m/s² with which its edge keeps the wheel
   * from sliding out. `drag`: share of the speed lost per second.
   */
  gutter: { from: 0, to: 0.42, depth: 0.04, hold: 0.25, edge: 6, speed: [6, 12] as const, drag: 0.03 },
}

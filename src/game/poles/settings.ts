export type PoleKind = 'sign' | 'guide' | 'lamp' | 'delineator' | 'mirror'

/** How a pole takes a hit. It bends at its foot and never breaks. */
export interface PoleSettings {
  /** Metres. */
  radius: number
  /** Speed of a car, in m/s, below which it holds without a mark. */
  holds: number
  /** Newtons with which the steel resists while it bends. */
  force: number
  /** Metres it is pushed at the height of a bumper before it lies down, and the car drives over it. */
  liesDown: number
  /** Metres of its foot that curve. The rest stays straight. */
  curve: number
  /** Metres pushed from which its light goes out for good. */
  goesOut: number
}

/** A car of 1500 kg flattens a sign from about 25 km/h, a street lamp from about 45 km/h. */
export const poleSettings: Record<PoleKind, PoleSettings> = {
  sign: { radius: 0.05, holds: 1, force: 25_000, liesDown: 1.4, curve: 0.45, goesOut: Infinity },
  // A thick mast: the board hangs over the lane.
  guide: { radius: 0.12, holds: 2, force: 100_000, liesDown: 1.4, curve: 0.9, goesOut: Infinity },
  lamp: { radius: 0.1, holds: 2, force: 80_000, liesDown: 1.4, curve: 0.9, goesOut: 0.4 },
  mirror: { radius: 0.05, holds: 1, force: 25_000, liesDown: 1.4, curve: 0.45, goesOut: Infinity },
  // Plastic: any car lays it down.
  delineator: { radius: 0.04, holds: 0.5, force: 5_000, liesDown: 0.7, curve: 0.25, goesOut: Infinity },
}

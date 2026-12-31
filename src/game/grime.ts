/** How fast a car gets dirty: share of the dirtiest it can be, per kilometre. */
export const grimeSettings = { wet: 0.06, earth: 0.5, grass: 0.9, snow: 0.05 }

interface Ground {
  /** Water and snow on the road, earth on it, 0 to 1. */
  wet: number
  snow: number
  earth: number
  onGrass: boolean
}

/** Dirt on a car after some more metres: 0 is clean, 1 is as dirty as it gets. */
export function soil(grime: number, metres: number, { wet, snow, earth, onGrass }: Ground, settings = grimeSettings): number {
  const rate = settings.wet * wet + settings.snow * snow + settings.earth * earth + (onGrass ? settings.grass : 0)
  return 1 - (1 - grime) * Math.exp((-rate * metres) / 1000)
}

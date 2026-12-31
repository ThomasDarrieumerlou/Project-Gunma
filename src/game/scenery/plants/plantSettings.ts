/** How many real plants are drawn. Read once, when a game starts. */
export type PlantLevelId = 'low' | 'medium' | 'high'

export interface PlantLevel {
  name: string
  /** Metres around the camera where trees have their real branches. Beyond, a picture of each. */
  trees: number
  /** Metres around the camera with fine grass, then with the lighter tufts that go on further. 0 for none. */
  grass: number
  meadow: number
  /** Share of the tufts that are kept. */
  density: number
}

export const plantLevels: Record<PlantLevelId, PlantLevel> = {
  low: { name: 'Légère (sans herbe 3D)', trees: 30, grass: 0, meadow: 0, density: 0 },
  medium: { name: 'Moyenne', trees: 48, grass: 18, meadow: 65, density: 0.6 },
  high: { name: 'Riche', trees: 62, grass: 24, meadow: 90, density: 1 },
}

/** Colours of the wood, and of the leaves, by family of trees. */
export const foliageSettings = {
  bark: { cedar: 0x5a4032, pine: 0x7a4b34, round: 0x4f4539, birch: 0xb9b4a6, bamboo: 0x6f7f45, bush: 0x4f4136 },
  /** Leaves that stay all year. */
  green: { cedar: 0x27452f, pine: 0x35523a, round: 0x3b5730, birch: 0x3b5730, bamboo: 0x6a8a3c, bush: 0x3b5730 },
  /** Brightness of the leaves in the shade of others, and of those in the light: far apart, as in a drawing. */
  tones: [0.34, 1.5],
}

/** Grass is drawn twice, one over the other: many fine tufts close to the camera, and a few wide ones as far as they show. */
export interface GrassLayer {
  /** Metres: side of the squares that are planted together. */
  cell: number
  /** Tufts tried on each square metre, for the shares of `grassSettings`. */
  perSquareMetre: number
  /** In a tuft. */
  blades: number
  /** Triangles in a blade: 3 for one that bends, 1 for a plain one. */
  triangles: 1 | 3
  /** How much wider than `spread` a tuft is. */
  spread: number
  /** How much a blade widens on each metre from the camera: it stays thicker than a dot of the screen. */
  widen: number
  /** Metres: planted that much before it shows. */
  ahead: number
}

export const grassLayers: Record<'fine' | 'wide', GrassLayer> = {
  fine: { cell: 12, perSquareMetre: 6, blades: 6, triangles: 3, spread: 1, widen: 0.1, ahead: 14 },
  wide: { cell: 30, perSquareMetre: 1.3, blades: 8, triangles: 1, spread: 4, widen: 0.09, ahead: 30 },
}

/** One kind of grass. Sizes in metres. */
interface Blade {
  height: [number, number]
  width: number
  /** From the middle of the tuft to its blades. */
  spread: number
  /** How far the tips lean out, as a share of the height. */
  lean: number
  /** Share of a blade that is a plume. */
  plume: number
}

export type BladeId = 'short' | 'medium' | 'tall' | 'susuki' | 'sasa' | 'fern'

export const grassSettings = {
  blades: {
    /** Mown: villages, around the houses. */
    short: { height: [0.04, 0.09], width: 0.012, spread: 0.13, lean: 0.35, plume: 0 },
    /** Kept low along the roads. */
    medium: { height: [0.14, 0.32], width: 0.02, spread: 0.14, lean: 0.5, plume: 0 },
    /** Slopes and waste ground. */
    tall: { height: [0.4, 0.8], width: 0.026, spread: 0.14, lean: 0.4, plume: 0 },
    /** Japanese silver grass, with its plumes. */
    susuki: { height: [1, 1.8], width: 0.026, spread: 0.12, lean: 0.35, plume: 0.24 },
    /** Dwarf bamboo, then ferns, in the undergrowth. */
    sasa: { height: [0.3, 0.7], width: 0.075, spread: 0.16, lean: 0.55, plume: 0 },
    fern: { height: [0.3, 0.6], width: 0.085, spread: 0.05, lean: 0.85, plume: 0 },
  } satisfies Record<BladeId, Blade> as Record<BladeId, Blade>,
  /** Share of the tufts that grows: beside a road, mown, on open ground, and in the woods. */
  share: { edge: 1, short: 0.8, open: 0.6, woods: 0.4 },
  /** Metres beyond the asphalt: where the first ones grow, with a gutter, on gravel, and up to where they are kept low. */
  from: 0.3,
  gutter: 0.75,
  gravel: 1.7,
  mown: 2.4,
  /** Metres beyond the asphalt where susuki may start: closer, it would hide the bends. */
  susukiFrom: 4,
  /** Susuki grows in patches: above this much of the noise, 0 to 1. */
  susukiAbove: 0.52,
  /** Steeper ground, in metres per metre, holds none. */
  steepest: 1.3,
  sasa: 0x47602f,
  fern: 0x3e5629,
  plume: 0xb3a583,
  /** What is left of the height under a wheel. */
  flattened: 0.22,
}

/** Bushes where the forest stops, along the roads. */
export const bushSettings = {
  /** Metres of road for one, on each side. */
  every: 5,
  height: [0.9, 2.1],
  /** Radius for a height of 1. */
  radius: 0.62,
  /** Density of the trees around, 0 to 1, from which they grow. */
  woods: 0.25,
}

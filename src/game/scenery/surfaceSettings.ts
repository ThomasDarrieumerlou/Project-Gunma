/** Looks of the ground and of the asphalt. Colours, then sizes in metres. */
export const groundSettings = {
  /** Fresh and dry grass, in large patches. */
  grass: 0x46553a,
  dryGrass: 0x5f5d3e,
  /** Under the trees. */
  litter: 0x453e30,
  /** Share of green there: between two plants, and where they are too far to be drawn. */
  undergrowth: 0.6,
  earth: 0x544c3e,
  rock: 0x63625d,
  /** Along the asphalt. */
  gravel: 0x6e695f,
  /** Average width of the gravel: along any road, and on a gravel roadside. */
  gravelWidth: [0.5, 3],
  /** How far dead leaves gather beside a road through the forest, and the moss at the edge. */
  leavesWidth: 4,
  moss: 0x3f4f2a,
  /** The top of the conifers, seen from afar. */
  canopy: 0x24402e,
  /** Size of a plot in the fields, and from a furrow to the next. */
  plot: [46, 78],
  furrow: 1.1,
  mossWidth: 0.9,
  /** Slopes where grass gives way to earth, then earth to rock, in degrees: start and end. */
  earthSlope: [38, 52],
  rockSlope: [52, 64],
  /** Share of the brightness that changes from place to place. */
  contrast: 0.35,
}

export const asphaltSettings = {
  color: 0x46484e,
  /** Furthest the earth creeps over the edge. Less than the space outside the white line. */
  creep: 0.4,
  /** Share of the brightness that changes from place to place. */
  contrast: 0.22,
  /** Darkening where the wheels pass, in a repair and in a crack. */
  wheels: 0.12,
  repair: 0.2,
  crack: 0.3,
  /** One lane out of this many has a repair, looked for every `repairEvery` metres. */
  repairOdds: 7,
  repairEvery: 19,
  /** New, and after years of sun and tyres. */
  fresh: 0x2b2d32,
  pale: 0x6d6d69,
  /** How much stronger the bumps and the potholes look than they are. */
  relief: 1.2,
}

/** Lines and marks painted on the roads. Wear goes from 0, new, to about 0.7, nearly gone. */
export const paintSettings = {
  white: 0xd8d8d0,
  yellow: 0xd99a2b,
  /** Rough red bands of the tight bends. */
  red: 0x74402f,
  /** Lids of the sewers. */
  iron: 0x26272a,
  wear: {
    /** Everywhere, and what comes on top: in a bend, at a junction or a crossing, and where the wheels pass. */
    age: 0.22,
    bend: 0.16,
    junction: 0.13,
    wheels: 0.1,
    /** Radius of a bend in metres: where wear starts, and where it is full. */
    bendRadius: [150, 30],
    /** Metres around a junction. */
    junctionReach: 25,
  },
  /** Share of the brightness lost to dirt. */
  dirt: 0.3,
}

/** Of a broken road. The car feels it too. Metres. */
export const reliefSettings = {
  /** How deep a pothole is, and how high the bumps are from top to bottom. */
  depth: 0.05,
  bump: 0.06,
  /** One pothole at most in a square of this side, share of them at the worst, and the smallest and largest radius. */
  cell: 2.4,
  share: 0.12,
  radius: [0.16, 0.45] as const,
}

/** Marks of tyres that braked or slid. */
export const rubberSettings = {
  color: 0x17181a,
  opacity: 0.62,
  /** Metres: of a tyre, between both, and of a mark. */
  width: 0.2,
  between: 1.5,
  length: [9, 26] as [number, number],
  /** Metres it slides to the side in a bend. */
  slides: 0.9,
  /** Radius of a bend, in metres, from which cars leave some, and metres between two places looked at. */
  bend: 90,
  every: 45,
}

/** Everything in concrete beside the roads. Sizes in metres. */
export const concreteSettings = {
  color: 0x74766f,
  /** Kerbs, a little lighter. */
  kerb: 0x92938b,
  kerbLength: 0.6,
  /** Paving stones of a sidewalk. */
  slab: 0.3,
  /** Yellow blocks with bumps that guide blind people, on the sidewalks of a town. */
  tactile: { color: 0xb8942c, width: 0.3, from: 1.5 },
  /** From a joint to the next, along a gutter and between two lids. A metal grate replaces a lid now and then. */
  gutterLength: 2,
  lidLength: 0.5,
  grateEvery: 10,
  /** Walls: height of a pour of concrete, size of a stone, mesh of a net between its cables. */
  pour: 1.2,
  stone: 0.42,
  cables: 2.5,
}

/** The shine of a wet road. */
export const wetSettings = {
  /** How much it returns the lamps and the sky. */
  lamps: 5,
  sky: 0.38,
  /** The sky again, in a puddle. */
  puddle: 0.8,
  /** Higher: shorter and sharper streaks under the lamps. */
  sharpness: 160,
}

/** Snow on the ground, the trees and the roofs. */
export const snowSettings = {
  /** Red, green and blue, 0 to 1. A little warm: the light of the sky is blue. */
  color: [0.95, 0.88, 0.76],
  /** Share of its brightness left in the middle of a road, where cars press it. It is whole on the sides, where it heaps up. */
  packed: 0.64,
}

/** Dead leaves on the roads. How many lie there and their colour: `weather/seasons.ts`. */
export const litterSettings = {
  /** Metres from the edge of the road where trees are looked for: their leaves reach it. */
  from: [7, 15, 23],
  /** Broadleaf trees around, 0 to 1, from which a road gets all the leaves of the season. */
  full: 0.7,
  /** Share of the leaves that stays in the middle of the road, and from where they gather: 0 in the middle, 1 on the edge. */
  middle: 0.16,
  gather: [0.5, 1],
  /** What a hollow keeps, on top of the rest. */
  hollow: 0.35,
}

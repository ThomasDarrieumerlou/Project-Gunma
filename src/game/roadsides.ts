import type { RoadSide } from './track'

export type Soil = 'grass' | 'gravel' | 'leaves'
/** At the foot of a slope, or under concrete lids in town. */
export type Drain = 'gutter' | 'covered'
export type WallKind = 'concrete' | 'stone' | 'net'

/** What lies along one side of a road. Laid by scripts/build-map/roadsides.mjs. */
export interface Roadside extends RoadSide {
  soil: Soil
  drain: Drain | null
  /** How the steep ground is held, where there is some. */
  wall: WallKind
  /** Between houses. */
  isTown: boolean
}

interface SoilSpec {
  /** Share of the grip and of the cornering of the car that is left. */
  grip: number
  /** Share of the speed lost per second. */
  drag: number
  /** Of the wheels on it: volume and pitch against the recording, and Hz above which it is muffled. */
  sound: { volume: number; pitch: number; lowPass: number }
  /** What the wheels throw up. `amount`: 0 to 1. */
  dust: { color: number; amount: number }
}

/** How each soil drives, sounds and flies. Their colours are in scenery/surfaceSettings.ts. */
export const SOILS: Record<Soil, SoilSpec> = {
  grass: { grip: 1, drag: 0.9, sound: { volume: 0.7, pitch: 1, lowPass: 3500 }, dust: { color: 0x7d7358, amount: 0.35 } },
  gravel: { grip: 0.65, drag: 0.75, sound: { volume: 0.9, pitch: 1.25, lowPass: 9000 }, dust: { color: 0xa79c88, amount: 1 } },
  leaves: { grip: 0.75, drag: 0.9, sound: { volume: 0.6, pitch: 0.8, lowPass: 2200 }, dust: { color: 0x5f4c36, amount: 0.5 } },
}

/** Where nothing is known. */
export const PLAIN: Omit<Roadside, keyof RoadSide> = { soil: 'grass', drain: null, wall: 'concrete', isTown: false }

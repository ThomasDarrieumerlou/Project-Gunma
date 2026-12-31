// What the garage changes on a car. Kept from one game to the next.
import { MathUtils } from 'three'
import { isStock, partIds, readTuning, stockTuning, type Tuning } from './tuning'

export type FinishId = 'gloss' | 'matt' | 'pearl'
export type TyreId = 'road' | 'sport' | 'rain' | 'snow'

export interface CarSetup {
  paint: number
  finish: FinishId
  /** Colour of the bottom of the doors and of the bumpers. Null: the same as the rest. */
  lower: number | null
  tyres: TyreId
  tuning: Tuning
}

export const paints: readonly { name: string; color: number }[] = [
  { name: 'Turquoise', color: 0x0f8f86 },
  { name: 'Blanc', color: 0xe9eae6 },
  { name: 'Argent', color: 0x9aa1a8 },
  { name: 'Gris foncé', color: 0x3a3f45 },
  { name: 'Noir', color: 0x101214 },
  { name: 'Rouge', color: 0xa81420 },
  { name: 'Orange', color: 0xd9581a },
  { name: 'Jaune', color: 0xe0b01c },
  { name: 'Vert', color: 0x1d5a35 },
  { name: 'Bleu', color: 0x1b469c },
  { name: 'Violet', color: 0x4d2a78 },
]

/** `pearl`: how much another hue shows on what one sees at an angle, 0 to 1. */
export const finishes: Record<FinishId, { name: string; roughness: number; metalness: number; pearl: number }> = {
  gloss: { name: 'Brillante', roughness: 0.35, metalness: 0.35, pearl: 0 },
  matt: { name: 'Mate', roughness: 0.95, metalness: 0.05, pearl: 0 },
  pearl: { name: 'Nacrée', roughness: 0.3, metalness: 0.45, pearl: 0.75 },
}

export interface TyreSpec {
  name: string
  note: string
  /** Grip compared with the road tyres: on a dry road, a wet one, and snow. */
  dry: number
  wet: number
  snow: number
  /** Compared with the road tyres too: grip lost in puddles, grip lost on black ice, wear. */
  puddles: number
  ice: number
  wear: number
}

export const tyreKinds: Record<TyreId, TyreSpec> = {
  road: { name: 'Route', note: "D'origine, bons partout", dry: 1, wet: 1, snow: 1, puddles: 1, ice: 1, wear: 1 },
  sport: { name: 'Sport', note: 'Accrochent sur le sec, glissent sous la pluie', dry: 1.07, wet: 0.93, snow: 0.8, puddles: 1.3, ice: 1.1, wear: 1.6 },
  rain: { name: 'Pluie', note: 'Tiennent dans les flaques, moins bons sur le sec', dry: 0.95, wet: 1.12, snow: 1, puddles: 0.5, ice: 1, wear: 1.3 },
  snow: { name: 'Neige', note: 'Pour la neige et le verglas', dry: 0.9, wet: 0.97, snow: 1.3, puddles: 0.9, ice: 0.6, wear: 1.3 },
}

export const stockSetup: CarSetup = { paint: paints[0]!.color, finish: 'gloss', lower: null, tyres: 'road', tuning: stockTuning() }

/** What changes the driving: all but the paint. */
export type Mechanics = Pick<CarSetup, 'tyres' | 'tuning'>

export const presets: readonly ({ name: string; note: string } & Mechanics)[] = [
  { name: 'Origine', note: 'La voiture telle quelle', tyres: 'road', tuning: stockTuning() },
  { name: 'Descente', note: 'Vive et accrochée, sur le sec', tyres: 'sport', tuning: { engine: 'stage1', gearbox: 'short', height: 'low', springs: 'hard', brakes: 'front', camber: 'sport' } },
  { name: 'Drift', note: 'Part facilement et repart fort', tyres: 'road', tuning: { engine: 'stage2', gearbox: 'short', height: 'low', springs: 'hard', brakes: 'rear', camber: 'strong' } },
  { name: 'Pluie', note: 'Stable et souple dans les flaques', tyres: 'rain', tuning: { engine: 'stock', gearbox: 'stock', height: 'stock', springs: 'soft', brakes: 'front', camber: 'stock' } },
  { name: 'Neige', note: 'Haute et douce, pour la neige et le verglas', tyres: 'snow', tuning: { engine: 'stock', gearbox: 'long', height: 'high', springs: 'soft', brakes: 'front', camber: 'stock' } },
]

export const isSame = (a: Mechanics, b: Mechanics): boolean => a.tyres === b.tyres && partIds.every((id) => a.tuning[id] === b.tuning[id])

/** Whether it drives differently: its times are then kept apart. Paint does not count. */
export const isModified = ({ tyres, tuning }: Mechanics): boolean => tyres !== stockSetup.tyres || !isStock(tuning)

/** `wet` and `cover`, water and snow on the road: 0 to 1. */
export const tyreGrip = ({ dry, wet: inWater, snow }: TyreSpec, wet: number, cover: number): number => MathUtils.lerp(MathUtils.lerp(dry, inWater, wet), snow, cover)

/** What was saved, without what is missing or makes no sense. */
export function readSetup(saved: unknown): CarSetup {
  const { paint, finish, lower, tyres, tuning } = (typeof saved === 'object' && saved ? saved : {}) as Partial<Record<keyof CarSetup, unknown>>
  const isColor = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 0xffffff
  const isIn = <Id extends string>(id: unknown, kinds: Record<Id, unknown>): id is Id => typeof id === 'string' && Object.hasOwn(kinds, id)
  return {
    paint: isColor(paint) ? paint : stockSetup.paint,
    finish: isIn(finish, finishes) ? finish : stockSetup.finish,
    lower: isColor(lower) ? lower : null,
    tyres: isIn(tyres, tyreKinds) ? tyres : stockSetup.tyres,
    tuning: readTuning(tuning),
  }
}

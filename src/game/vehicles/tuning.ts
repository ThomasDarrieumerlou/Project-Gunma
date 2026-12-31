// What the garage can adjust under the bodywork. A new adjustment, or a new choice, is an entry here.
import type { VehicleSpec } from './spec'

export type PartId = 'engine' | 'gearbox' | 'height' | 'springs' | 'brakes' | 'camber'
/** The choice made for each part. `stock` is as the car came. */
export type Tuning = Record<PartId, string>

/** What a choice does to the vehicle file. Each one multiplies its value, except `lift` and `camber`. */
interface Effects {
  torque?: number
  /** Above 1, the gears are shorter. */
  finalDrive?: number
  /** Metres added under the body. */
  lift?: number
  frequency?: number
  antiRoll?: number
  /** Of the bends and of the drifts. */
  cornering?: number
  steerResponse?: number
  driftGrip?: number
  frontBrakes?: number
  rearBrakes?: number
  /** Speed from which braking into a bend starts a drift. */
  driftBraking?: number
  /** Degrees the top of the wheels leans inwards. */
  camber?: number
  tyreWear?: number
}

export interface Choice {
  name: string
  note: string
  effects: Effects
}

export interface TunedPart {
  name: string
  /** `stock` is always one of them. */
  choices: Record<string, Choice>
}

const STOCK = 'stock'

export const tunedParts: Record<PartId, TunedPart> = {
  engine: {
    name: 'Moteur',
    choices: {
      stock: { name: 'Origine', note: 'La puissance prévue pour la voiture', effects: {} },
      stage1: { name: 'Reprogrammé', note: '+10 % de puissance', effects: { torque: 1.1 } },
      stage2: { name: 'Préparé', note: '+20 % de puissance, patine plus vite sous la pluie', effects: { torque: 1.2 } },
    },
  },
  gearbox: {
    name: 'Rapports de boîte',
    choices: {
      short: { name: 'Courts', note: 'Meilleures reprises, moins de vitesse de pointe', effects: { finalDrive: 1.1 } },
      stock: { name: 'Origine', note: 'Un bon compromis', effects: {} },
      long: { name: 'Longs', note: 'Plus de vitesse de pointe, reprises plus molles', effects: { finalDrive: 0.9 } },
    },
  },
  height: {
    name: 'Hauteur',
    choices: {
      low: { name: 'Basse', note: '3 cm de moins : tient mieux, frotte plus vite', effects: { lift: -0.03, cornering: 1.02 } },
      stock: { name: 'Origine', note: 'La hauteur prévue pour la voiture', effects: {} },
      high: { name: 'Haute', note: '3 cm de plus : passe les bosses, tient un peu moins', effects: { lift: 0.03, cornering: 0.97 } },
    },
  },
  springs: {
    name: 'Suspension',
    choices: {
      soft: { name: 'Souple', note: 'Douce sur les routes abîmées, tourne moins vivement', effects: { frequency: 0.85, antiRoll: 0.7, steerResponse: 0.88 } },
      stock: { name: 'Origine', note: 'Un bon compromis', effects: {} },
      hard: { name: 'Dure', note: 'Vive et plate en virage, secoue sur les bosses', effects: { frequency: 1.25, antiRoll: 1.5, steerResponse: 1.15, cornering: 1.015 } },
    },
  },
  brakes: {
    name: 'Répartition du freinage',
    choices: {
      front: { name: "Vers l'avant", note: 'Reste stable quand on freine en virage', effects: { frontBrakes: 1.08, rearBrakes: 0.8, driftBraking: 1.4 } },
      stock: { name: 'Origine', note: 'Un bon compromis', effects: {} },
      rear: { name: "Vers l'arrière", note: 'Part en dérive plus facilement au freinage', effects: { frontBrakes: 0.88, rearBrakes: 1.18, driftBraking: 0.75, driftGrip: 0.9 } },
    },
  },
  camber: {
    name: 'Carrossage',
    choices: {
      stock: { name: 'Droit', note: 'Freine le mieux, use le moins les pneus', effects: {} },
      sport: { name: 'Sport', note: 'Roues penchées de 1,5° : tient mieux, use plus les pneus', effects: { camber: 1.5, cornering: 1.02, frontBrakes: 0.98, rearBrakes: 0.98, tyreWear: 1.15 } },
      strong: { name: 'Marqué', note: 'Roues penchées de 3,5° : encore plus', effects: { camber: 3.5, cornering: 1.035, frontBrakes: 0.95, rearBrakes: 0.95, tyreWear: 1.35 } },
    },
  },
}

export const partIds = Object.keys(tunedParts) as PartId[]

const each = (choose: (id: PartId) => string) => Object.fromEntries(partIds.map((id) => [id, choose(id)])) as Tuning

export const stockTuning = (): Tuning => each(() => STOCK)
export const isStock = (tuning: Tuning): boolean => partIds.every((id) => tuning[id] === STOCK)

/** What was saved, as it came for what is missing or no longer exists. */
export function readTuning(saved: unknown): Tuning {
  const choices = (typeof saved === 'object' && saved ? saved : {}) as Partial<Record<PartId, unknown>>
  return each((id) => {
    const choice = choices[id]
    return typeof choice === 'string' && Object.hasOwn(tunedParts[id].choices, choice) ? choice : STOCK
  })
}

/** The vehicle once adjusted. The file itself never changes. */
export function tune(spec: VehicleSpec, tuning: Tuning): VehicleSpec {
  const effects = partIds.map((id) => tunedParts[id].choices[tuning[id]]!.effects)
  const times = (key: keyof Effects) => effects.reduce((all, effect) => all * (effect[key] ?? 1), 1)
  const sum = (key: keyof Effects) => effects.reduce((all, effect) => all + (effect[key] ?? 0), 0)
  const { handling, physics, strain } = spec
  const { engine, gearbox, suspension, brakes } = physics
  const lift = sum('lift')
  return {
    ...spec,
    handling: {
      ...handling,
      cornering: handling.cornering * times('cornering'),
      driftCornering: handling.driftCornering * times('cornering'),
      steerResponse: handling.steerResponse * times('steerResponse'),
      driftGrip: handling.driftGrip * times('driftGrip'),
      driftBraking: handling.driftBraking * times('driftBraking'),
    },
    physics: {
      ...physics,
      engine: { ...engine, maxTorque: engine.maxTorque * times('torque') },
      gearbox: { ...gearbox, finalDrive: gearbox.finalDrive * times('finalDrive') },
      brakes: { ...brakes, front: brakes.front * times('frontBrakes'), rear: brakes.rear * times('rearBrakes') },
      suspension: {
        ...suspension,
        lift: suspension.lift + lift,
        rollCentre: suspension.rollCentre - lift, // the bend pushes at the same height above the road: a lower car leans less
        camber: suspension.camber + sum('camber'),
        frequency: suspension.frequency * times('frequency'),
        antiRollFront: suspension.antiRollFront * times('antiRoll'),
        antiRollRear: suspension.antiRollRear * times('antiRoll'),
      },
    },
    strain: { ...strain, tyres: { ...strain.tyres, wear: strain.tyres.wear * times('tyreWear') } },
  }
}

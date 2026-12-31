// Heat and wear of the tyres and the brakes, and what they take from the car.
import { MathUtils } from 'three'
import type { StrainSpec } from './vehicles/spec'

const { clamp, smoothstep } = MathUtils

export type StrainId = 'none' | 'light' | 'medium' | 'strong'

/** Picked in the menu. `impact` multiplies all the losses of the vehicle: 0, they are only shown. */
export const strainLevels: Record<StrainId, { name: string; impact: number }> = {
  none: { name: 'Sans effet', impact: 0 },
  light: { name: 'Léger', impact: 1 },
  medium: { name: 'Moyen', impact: 2 },
  strong: { name: 'Fort', impact: 3 },
}

/** Whatever the setting, the car can still turn and stop. */
const LEAST = 0.4
const FULL_PACE = 20 // m/s from which the tyres work the most
/** °C shown when cold, and at a heat of 1. */
const DEGREES = { tyres: [25, 120], brakes: [40, 650] } as const

/** What the car does during a step. Shares from 0 to 1, and m/s. */
export interface Effort {
  speed: number
  /** Of what the tyres can hold in a bend. */
  cornering: number
  /** Tyres rubbing sideways, or locked. */
  slide: number
  /** Brake pedal. */
  braking: number
  /** Water on the road: it cools. */
  wet: number
}

/** For the interface. `loss`: share of the grip or of the braking that is gone. */
export interface StrainReading {
  tyres: { degrees: number; wear: number; loss: number }
  brakes: { degrees: number; wear: number; loss: number }
}

export class Strain {
  impact = strainLevels.light.impact
  /** 0 is cold or new, 1 is as hot or as worn as it gets. */
  tyreHeat = 0
  tyreWear = 0
  brakeWear = 0
  readonly brakeHeat = { front: 0, rear: 0 }
  /** How fast these tyres wear, compared with the usual ones. */
  tyreRate = 1

  constructor(
    private spec: StrainSpec,
    /** Work of the rear brakes, as a share of the front ones. */
    private rearShare: number,
  ) {}

  /** Other settings on the same tyres and brakes: they stay as hot and as worn. */
  adjust(spec: StrainSpec, rearShare: number): void {
    this.spec = spec
    this.rearShare = rearShare
  }

  /** Cold tyres and brakes, all new. */
  renew(): void {
    this.renewTyres()
    this.renewBrakes()
  }

  renewTyres(): void {
    this.tyreHeat = this.tyreWear = 0
  }

  renewBrakes(): void {
    this.brakeWear = this.brakeHeat.front = this.brakeHeat.rear = 0
  }

  step(dt: number, { speed, cornering, slide, braking, wet }: Effort): void {
    const { tyres, brakes } = this.spec
    const work = Math.max(slide, tyres.cornering * cornering ** 2) * Math.min(1, speed / FULL_PACE)
    this.tyreWear = Math.min(1, this.tyreWear + tyres.wear * this.tyreRate * work * (1 + this.tyreHeat) * dt)
    this.tyreHeat = clamp((this.tyreHeat + tyres.heating * work * dt) * Math.exp(-tyres.cooling * (1 + 2 * wet) * dt), 0, 1)

    const metres = braking * speed * dt
    const left = Math.exp(-brakes.cooling * (1 + wet) * dt)
    const { brakeHeat } = this
    this.brakeWear = Math.min(1, this.brakeWear + brakes.wear * metres * (1 + brakeHeat.front))
    brakeHeat.front = Math.min(1, (brakeHeat.front + brakes.heating * metres) * left)
    brakeHeat.rear = Math.min(1, (brakeHeat.rear + brakes.heating * this.rearShare * metres) * left)
  }

  /** Share of the grip left. */
  get grip(): number {
    return this.left(this.spec.tyres, this.tyreHeat, this.tyreWear)
  }

  /** Share of the braking left. */
  get braking(): number {
    return this.left(this.spec.brakes, this.brakeHeat.front, this.brakeWear)
  }

  read(): StrainReading {
    const degrees = ([cold, hot]: readonly [number, number], heat: number) => cold + (hot - cold) * heat
    return {
      tyres: { degrees: degrees(DEGREES.tyres, this.tyreHeat), wear: this.tyreWear, loss: 1 - this.grip },
      brakes: { degrees: degrees(DEGREES.brakes, this.brakeHeat.front), wear: this.brakeWear, loss: 1 - this.braking },
    }
  }

  private left({ hotFrom, hotLoss, wornLoss }: StrainSpec['tyres' | 'brakes'], heat: number, wear: number): number {
    return Math.max(LEAST, 1 - this.impact * (hotLoss * smoothstep(heat, hotFrom, 1) + wornLoss * wear))
  }
}

import type { Exhaust } from './vehicles/spec'

/** What it needs to know at each frame. */
export interface EngineState {
  /** Share of the redline, and of the throttle, 0 to 1. */
  revs: number
  throttle: number
  isShifting: boolean
}

const LOADING = 0.4 // seconds of full throttle that leave enough fuel to burn
const GAP = [0.06, 0.2] as const // seconds between two bangs

/** Fuel that burns in the exhaust, when the foot lifts at high revs or when the gear changes. */
export class Backfire {
  private fuel = 0
  private wasShifting = false
  /** Seconds until each of the bangs to come. */
  private bangs: number[] = []

  constructor(
    private readonly spec: Exhaust['backfire'],
    private readonly random: () => number = Math.random,
  ) {}

  /** Loudness of the bang of this frame, 0 to 1. 0 most of the time. */
  update({ revs, throttle, isShifting }: EngineState, delta: number): number {
    const { from, most, onShift } = this.spec
    const isHigh = revs > from
    if (isShifting && !this.wasShifting && throttle > 0.6 && this.fuel === 1 && this.random() < onShift) this.bangs.push(0.05)
    this.wasShifting = isShifting
    if (throttle > 0.6 && isHigh) this.fuel = Math.min(1, this.fuel + delta / LOADING)
    else if (throttle < 0.2) {
      if (this.fuel > 0.5 && isHigh) this.light(1 + Math.floor(this.random() * most * Math.min(1, (revs - from) / (1 - from) + 0.4)))
      this.fuel = 0
    }
    this.bangs = this.bangs.map((left) => left - delta)
    const isNow = this.bangs.some((left) => left <= 0)
    this.bangs = this.bangs.filter((left) => left > 0)
    return isNow ? 0.5 + 0.5 * this.random() : 0
  }

  private light(count: number): void {
    let at = 0
    for (let i = 0; i < Math.min(count, this.spec.most); i++) this.bangs.push((at += GAP[0] + (GAP[1] - GAP[0]) * this.random()))
  }
}

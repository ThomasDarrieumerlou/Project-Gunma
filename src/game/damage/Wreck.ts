import type { Blow } from '../car'
import type { CarModel } from '../scenery/carModel'
import type { PartName, VehicleSpec } from '../vehicles/spec'
import { Bodywork } from './Bodywork'

/** `loose`: hangs by one side. */
export type PartState = 'fixed' | 'loose' | 'lost'

/** The shape a car takes, hit after hit. The same hits in the same order always give the same wreck. */
export class Wreck {
  /** Hits since the last repair, the oldest first, and how many repairs there were. */
  blows: Blow[] = []
  repairs = 0
  private readonly bodywork: Bodywork
  private readonly states = new Map<PartName, PartState>()

  constructor(readonly model: CarModel, private readonly spec: VehicleSpec) {
    this.bodywork = new Bodywork(model.body, spec.dimensions, spec.damage)
  }

  stateOf(name: PartName): PartState {
    return this.states.get(name) ?? 'fixed'
  }

  /** Whether there is anything to repair. */
  get isDamaged(): boolean {
    return this.states.size > 0 || this.bodywork.isBent || this.model.lamps.some(({ isBroken }) => isBroken)
  }

  /** Returns the parts that fall now: they are still in their place in the model. */
  take(blows: readonly Blow[]): PartName[] {
    if (!blows.length) return []
    this.blows.push(...blows)
    for (const blow of blows) this.bodywork.dent(blow)
    this.bodywork.settle()
    return this.checkParts()
  }

  repair(): void {
    if (this.blows.length) this.repairs++
    this.blows = []
    this.bodywork.repair()
    this.states.clear()
    this.model.reassemble()
  }

  private checkParts(): PartName[] {
    const { parts, lamps } = this.spec.damage
    const fallen: PartName[] = []
    for (const [name, part] of this.model.parts) {
      const state = this.stateOf(name)
      if (state === 'lost') continue
      const { loosens, falls } = parts[name]
      const crush = this.bodywork.crushOf(part.group)
      if (crush >= falls) {
        this.states.set(name, 'lost')
        fallen.push(name)
      } else if (crush >= loosens && state === 'fixed') {
        this.states.set(name, 'loose')
        this.model.hang(name)
      }
    }
    for (const lamp of this.model.lamps) {
      if (!lamp.isBroken && this.bodywork.crushOf(lamp.mesh) >= lamps.breaks) this.model.breakLamp(lamp)
    }
    return fallen
  }
}

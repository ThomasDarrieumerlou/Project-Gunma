import { Quaternion, Vector3 } from 'three'
import type { Car } from '../car'
import type { World } from '../physics/World'
import type { CarModel } from '../scenery/carModel'
import type { PartName } from '../vehicles/spec'
import { Bodywork } from './Bodywork'
import { LooseParts } from './LooseParts'

/** `loose`: hangs by one side. */
type State = 'fixed' | 'loose' | 'lost'

/** What crashes do to the look of a car: dents, parts that hang then fall, lamps that go out. It drives the same. */
export class CarDamage {
  readonly loose: LooseParts
  private readonly bodywork: Bodywork
  private readonly states = new Map<PartName, State>()

  constructor(
    world: World,
    private readonly car: Car,
    private readonly model: CarModel,
  ) {
    this.loose = new LooseParts(world)
    this.bodywork = new Bodywork(model.body, car.spec.dimensions, car.spec.damage)
  }

  stateOf(name: PartName): State {
    return this.states.get(name) ?? 'fixed'
  }

  /** Whether there is anything to repair. */
  get isDamaged(): boolean {
    return this.states.size > 0 || this.bodywork.isBent || this.model.lamps.some(({ isBroken }) => isBroken)
  }

  /** Hanging, the hood would hide the road from who looks over it. */
  showHood(isBehindCar: boolean): void {
    this.model.parts.get('hood')!.group.visible = isBehindCar || this.stateOf('hood') !== 'loose'
  }

  /** Call it after the model moved with the car. */
  update(delta: number): void {
    const blows = this.car.takeBlows()
    for (const blow of blows) this.bodywork.dent(blow)
    if (blows.length) {
      this.bodywork.settle()
      this.checkParts()
    }
    this.loose.update(delta)
  }

  repair(): void {
    this.car.takeBlows()
    this.loose.clear()
    this.bodywork.repair()
    this.states.clear()
    this.model.reassemble()
  }

  private checkParts(): void {
    const { parts, lamps } = this.car.spec.damage
    for (const [name, part] of this.model.parts) {
      const state = this.stateOf(name)
      if (state === 'lost') continue
      const { loosens, falls, mass } = parts[name]
      const crush = this.bodywork.crushOf(part.group)
      if (crush >= falls) {
        this.states.set(name, 'lost')
        // Up and away from the middle of the car, on top of its own speed.
        const away = part.away.clone().applyQuaternion(this.model.root.getWorldQuaternion(new Quaternion()))
        this.loose.drop(part.group, mass, this.car.velocity.clone().multiplyScalar(0.9).add(away).add(new Vector3(0, 1.5, 0)))
      } else if (crush >= loosens && state === 'fixed') {
        this.states.set(name, 'loose')
        this.model.hang(name)
      }
    }
    for (const lamp of this.model.lamps) {
      if (!lamp.isBroken && this.bodywork.crushOf(lamp.mesh) >= lamps.breaks) this.model.breakLamp(lamp)
    }
  }
}

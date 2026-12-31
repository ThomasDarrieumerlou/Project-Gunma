import { Quaternion, Vector3 } from 'three'
import type { Car } from '../car'
import type { World } from '../physics/World'
import type { CarModel } from '../scenery/carModel'
import type { PartName } from '../vehicles/spec'
import { LooseParts } from './LooseParts'
import { Wreck, type PartState } from './Wreck'

/** What crashes do to the look of a car: dents, parts that hang then fall, lamps that go out. It drives the same. */
export class CarDamage {
  readonly loose: LooseParts
  readonly wreck: Wreck

  constructor(
    world: World,
    private readonly car: Car,
    private readonly model: CarModel,
  ) {
    this.loose = new LooseParts(world)
    this.wreck = new Wreck(model, car.spec)
  }

  stateOf(name: PartName): PartState {
    return this.wreck.stateOf(name)
  }

  get isDamaged(): boolean {
    return this.wreck.isDamaged
  }

  /** Hanging, the hood would hide the road from who looks over it. */
  showHood(isBehindCar: boolean): void {
    this.model.parts.get('hood')!.group.visible = isBehindCar || this.stateOf('hood') !== 'loose'
  }

  /** Call it after the model moved with the car. */
  update(delta: number): void {
    for (const name of this.wreck.take(this.car.takeBlows())) {
      const { group, away } = this.model.parts.get(name)!
      // Up and away from the middle of the car, on top of its own speed.
      const flight = away.clone().applyQuaternion(this.model.root.getWorldQuaternion(new Quaternion()))
      this.loose.drop(group, this.car.spec.damage.parts[name].mass, this.car.velocity.clone().multiplyScalar(0.9).add(flight).add(new Vector3(0, 1.5, 0)))
    }
    this.loose.update(delta)
  }

  repair(): void {
    this.car.takeBlows()
    this.loose.clear()
    this.wreck.repair()
  }
}

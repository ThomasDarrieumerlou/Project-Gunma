import type JoltModule from 'jolt-physics'
import { Box3, Group, Quaternion, Vector3, type Object3D } from 'three'
import type { World } from '../physics/World'

const FREE_FOR = 1 // seconds before the car can hit the part it just lost
const THINNEST = 0.06 // metres: thinner, it would fall through the ground

/** Parts a car lost on the way. They keep the shape the crash gave them. */
export class LooseParts {
  readonly root = new Group()
  private readonly parts: { holder: Group; body: JoltModule.BodyID; age: number }[] = []

  constructor(private readonly world: World) {}

  /** Takes a part away from its car. `velocity` is in the world. */
  drop(part: Object3D, mass: number, velocity: Vector3): void {
    part.updateWorldMatrix(true, true)
    const turn = part.getWorldQuaternion(new Quaternion())
    part.removeFromParent()
    part.position.set(0, 0, 0)
    part.quaternion.identity()
    const place = part.matrixWorld.clone()
    part.updateMatrixWorld(true)
    const box = new Box3().setFromObject(part)
    const middle = box.getCenter(new Vector3())
    const size = box.getSize(new Vector3()).max(new Vector3(THINNEST, THINNEST, THINNEST))

    const holder = new Group()
    part.position.copy(middle).negate()
    holder.add(part)
    holder.position.copy(middle.applyMatrix4(place))
    holder.quaternion.copy(turn)
    this.root.add(holder)
    const spin = new Vector3(velocity.z, 0, -velocity.x).multiplyScalar(0.15) // rolls the way it goes
    const body = this.world.addLoose(size, mass, holder.position, turn, velocity, spin)
    this.world.setTouchesCars(body, false)
    this.parts.push({ holder, body, age: 0 })
  }

  update(delta: number): void {
    for (const part of this.parts) {
      const { position, rotation } = this.world.poseOf(part.body)
      part.holder.position.copy(position)
      part.holder.quaternion.copy(rotation)
      if (part.age < FREE_FOR && part.age + delta >= FREE_FOR) this.world.setTouchesCars(part.body, true)
      part.age += delta
    }
  }

  clear(): void {
    for (const { holder, body } of this.parts.splice(0)) {
      holder.clear()
      holder.removeFromParent()
      this.world.remove(body)
    }
  }
}

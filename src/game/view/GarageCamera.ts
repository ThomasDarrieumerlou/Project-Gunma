import { MathUtils, Vector3, type PerspectiveCamera } from 'three'

const garageView = {
  /** Metres from the car, above its wheels, and above them where it looks. */
  distance: 5.6,
  height: 1.55,
  aim: 0.6,
  /** Radians it swings to each side of the front of the station, and seconds there and back. */
  swing: 1.15,
  period: 26,
  /** Share of the width of the picture the car is moved to the left: the menu is on the right. */
  aside: 0.15,
  field: 50,
}

/** Swings slowly around a car that stands still. It stays on the side of the road, where nothing hides the car. */
export class GarageCamera {
  private time = 0

  start(): void {
    this.time = 0
  }

  update(camera: PerspectiveCamera, car: Vector3, towardsRoad: Vector3, delta: number): void {
    const { distance, height, aim, swing, period, aside, field } = garageView
    this.time += delta
    const angle = swing * Math.sin(0.6 + (2 * Math.PI * this.time) / period)
    const way = towardsRoad.clone().applyAxisAngle(new Vector3(0, 1, 0), angle)
    camera.fov = field
    camera.position.copy(car).addScaledVector(way, distance).setY(car.y + height)
    camera.up.set(0, 1, 0)
    camera.lookAt(car.x, car.y + aim, car.z)
    const shift = Math.atan(2 * aside * camera.aspect * Math.tan(MathUtils.degToRad(field / 2)))
    camera.rotateY(-shift)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }
}

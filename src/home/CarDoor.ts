import { BoxGeometry, Group, Mesh, MeshLambertMaterial, MeshStandardMaterial, Plane, Vector3, type Material, type Matrix4 } from 'three'
import type { CarModel } from '../game/scenery/carModel'
import type { VehicleSpec } from '../game/vehicles/spec'

/** Shares of the length of the car, as drawn on its body by `CarBody`. */
const DOOR = { from: 0.335, to: 0.655 }
/** Metres from the middle of the car: beyond, everything belongs to the door. Its window leans inwards. The cut goes further, to make room for the seats. */
const [PANEL, WINDOW, HOLLOW] = [0.7, 0.41, 0.58]

/**
 * The door of the driver. The body of a car is a single piece: this cuts the door out of it, and draws the same body once more, cut the other way, on a hinge.
 * The graphics card does it with planes: nothing to model for another car.
 */
export class CarDoor {
  private readonly hinge = new Group()
  /** In the car: they all hold inside the door. */
  private readonly own: { panel: Plane[]; window: Plane[] }
  private readonly hole: Plane[]
  private readonly cut: Plane[]
  private readonly kept: { panel: Plane[]; window: Plane[] }
  private readonly pairs: [from: MeshStandardMaterial, to: MeshStandardMaterial][] = []

  constructor(private readonly model: CarModel, spec: VehicleSpec) {
    const { length, height, width, groundClearance } = spec.dimensions
    const { cabin } = spec.look
    const at = (share: number) => (share - 0.5) * length
    const [low, high] = [groundClearance + 0.13, cabin[1][1] * height - 0.035]
    // Behind the windscreen, that leans.
    const [foot, top] = [cabin[0], cabin[1]].map(([along, up]) => new Vector3(0, up! * height, at(along!))) as [Vector3, Vector3]
    const lean = new Vector3(0, foot.z - top.z, top.y - foot.y).normalize()
    const planes = (from: number) => [
      new Plane(new Vector3(1, 0, 0), -from),
      new Plane(new Vector3(0, 1, 0), -low), new Plane(new Vector3(0, -1, 0), high),
      new Plane(new Vector3(0, 0, 1), -at(DOOR.from)), new Plane(new Vector3(0, 0, -1), at(DOOR.to)),
      new Plane(lean.clone(), -lean.dot(foot) - 0.07),
    ]
    this.own = { panel: planes(PANEL), window: planes(WINDOW) }
    // The hole goes across the cabin, or its dark filling would hide the seats.
    this.hole = planes(-HOLLOW).map((plane) => plane.negate()) // three.js cuts what is behind all of them
    this.cut = this.hole.map((plane) => plane.clone())
    this.kept = { panel: planes(PANEL), window: planes(WINDOW) }

    const pivot = new Vector3(width / 2 - 0.04, 0, at(DOOR.from))
    this.hinge.position.copy(pivot)
    const copies = new Map<Material, MeshStandardMaterial>()
    for (const child of [...model.body.children]) {
      if (!(child instanceof Mesh) || !reaches(child, at(DOOR.from), at(DOOR.to))) continue
      const source = child.material as MeshStandardMaterial
      let copy = copies.get(source)
      if (!copy) {
        copy = source.clone()
        // The colours of the garage reach both, and so does the dirt.
        Object.assign(copy, { color: source.color, onBeforeCompile: source.onBeforeCompile, customProgramCacheKey: source.customProgramCacheKey, clippingPlanes: source === model.glass ? this.kept.window : this.kept.panel })
        Object.assign(source, { clippingPlanes: this.cut, clipIntersection: true })
        copies.set(source, copy)
        this.pairs.push([source, copy])
      }
      const half = new Mesh(child.geometry, copy)
      half.position.copy(pivot).negate()
      this.hinge.add(half)
    }
    // Its inside.
    const panel = new MeshLambertMaterial({ color: 0x3f434a })
    const belt = (cabin[0][1] + 0.01) * height
    this.hinge.add(new Mesh(new BoxGeometry(0.06, belt - low - 0.03, at(DOOR.to) - at(DOOR.from) - 0.06).translate(width / 2 - 0.15 - pivot.x, (belt + low) / 2, (at(DOOR.to) + at(DOOR.from)) / 2 - pivot.z), panel))
    model.root.add(this.hinge)
    this.set(0)
  }

  /** 0 is shut, `angle` in radians. To call again once the car is somewhere else. */
  set(angle: number): void {
    this.hinge.rotation.y = angle
    this.model.root.updateMatrixWorld(true)
    const follow = (planes: Plane[], from: Plane[], place: Matrix4) => planes.forEach((plane, i) => plane.copy(from[i]!).applyMatrix4(place))
    follow(this.cut, this.hole, this.model.root.matrixWorld)
    const back = new Vector3().copy(this.hinge.position).negate()
    for (const kind of ['panel', 'window'] as const) follow(this.kept[kind], this.own[kind].map((plane) => plane.clone().translate(back)), this.hinge.matrixWorld)
  }

  /** The finish of the paint, after a change. */
  refresh(): void {
    for (const [from, to] of this.pairs) [to.roughness, to.metalness] = [from.roughness, from.metalness]
  }
}

/** Lamps, pipes and bumpers have nothing to cut. */
function reaches(mesh: Mesh, front: number, back: number): boolean {
  mesh.geometry.computeBoundingBox()
  const { min, max } = mesh.geometry.boundingBox!
  return max.x > WINDOW && min.z < back && max.z > front
}

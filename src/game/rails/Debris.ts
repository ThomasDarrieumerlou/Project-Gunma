import type JoltModule from 'jolt-physics'
import { BoxGeometry, Color, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three'
import type { World } from '../physics/World'
import { MAX_DEBRIS, type RailSpec } from './settings'

const SAG = 1.5 // times its thickness: a broken piece is no longer straight

/** Pieces torn off the guard rails. They fall, roll and can be run over. */
export class Debris {
  readonly mesh: InstancedMesh
  private readonly pieces: { body: JoltModule.BodyID; size: Vector3; color: Color }[] = [] // oldest first
  private readonly matrix = new Matrix4()

  constructor(
    private readonly world: World,
    private readonly length: number,
  ) {
    const geometry = new BoxGeometry(1, 1, 1, 8)
    const { position } = geometry.attributes
    for (let i = 0; i < position!.count; i++) {
      position!.setZ(i, position!.getZ(i) + SAG * Math.cos(Math.PI * position!.getX(i)))
    }
    geometry.computeVertexNormals()
    this.mesh = new InstancedMesh(geometry, new MeshStandardMaterial({ roughness: 0.5, metalness: 0.2, dithering: true }), MAX_DEBRIS)
    for (let i = 0; i < MAX_DEBRIS; i++) this.mesh.setColorAt(i, new Color())
    this.mesh.count = 0
    this.mesh.frustumCulled = false
  }

  get count(): number {
    return this.pieces.length
  }

  throw({ piece, color }: RailSpec, position: Vector3, rotation: Quaternion, velocity: Vector3, spin: Vector3): void {
    if (this.pieces.length >= MAX_DEBRIS) this.world.remove(this.pieces.shift()!.body)
    const size = new Vector3(this.length, piece.height, piece.thickness)
    this.pieces.push({ body: this.world.addLoose(size, piece.mass, position, rotation, velocity, spin), size, color: new Color(color) })
  }

  clear(): void {
    for (const { body } of this.pieces.splice(0)) this.world.remove(body)
  }

  /** Puts the drawing where the physics engine moved the beams. */
  update(): void {
    this.mesh.count = this.pieces.length
    if (!this.pieces.length) return
    this.pieces.forEach(({ body, size, color }, i) => {
      const { position, rotation } = this.world.poseOf(body)
      this.mesh.setMatrixAt(i, this.matrix.compose(position, rotation, size))
      this.mesh.setColorAt(i, color)
    })
    this.mesh.instanceMatrix.needsUpdate = this.mesh.instanceColor!.needsUpdate = true
  }
}

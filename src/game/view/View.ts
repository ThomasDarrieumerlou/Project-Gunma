import { Box3, InstancedMesh, Mesh, Sphere, Vector3, type Object3D } from 'three'
import type { Track } from '../track'
import type { Terrain } from '../scenery/terrain'
import { viewSettings, type ViewSettings } from './settings'
import { TerrainView } from './TerrainView'

/** A rectangle of the map, in metres. */
export interface Area {
  left: number
  right: number
  top: number
  bottom: number
}

interface Piece {
  mesh: Mesh
  parent: Object3D
  sphere: Sphere
  /** Metres from which it is not drawn. */
  reach: number
  isLoaded: boolean
}

/**
 * Keeps on the graphics card only what is around the camera. Three.js then skips what is behind it.
 * `scenery` must not move, apart from a few instances. Its meshes leave the scene when they are far: Three.js goes through all it
 * holds for each picture, even what it does not draw. `visible` stays free for those who own them.
 */
export class View {
  readonly terrain: TerrainView
  private readonly pieces = new Set<Piece>()
  private readonly last = new Vector3(Infinity, 0, 0)

  constructor(
    terrain: Terrain,
    tracks: Track[],
    scenery: Object3D[],
    private readonly settings: ViewSettings = viewSettings,
  ) {
    this.terrain = new TerrainView(terrain, tracks, settings)
    for (const root of scenery) this.add(root)
  }

  /** More scenery, already in the scene. Gives what forgets it: its owner then takes it out and frees it. */
  add(root: Object3D): () => void {
    const own: Piece[] = []
    root.updateMatrixWorld()
    root.traverse((object) => {
      object.matrixAutoUpdate = false
      if (object instanceof Mesh) own.push({ mesh: object, parent: object.parent!, sphere: sphereOf(object), reach: Math.min(this.settings.distance, (object.userData.reach as number | undefined) ?? Infinity), isLoaded: true })
    })
    for (const piece of own) {
      this.pieces.add(piece)
      if (this.last.x !== Infinity) this.follow(piece, this.last)
    }
    return () => {
      for (const piece of own) {
        this.setLoaded(piece, false)
        this.pieces.delete(piece)
      }
    }
  }

  private follow(piece: Piece, camera: Vector3): void {
    const { stride, margin } = this.settings
    const gap = Math.hypot(piece.sphere.center.x - camera.x, piece.sphere.center.z - camera.z) - piece.sphere.radius
    this.setLoaded(piece, gap < piece.reach + (piece.isLoaded ? margin : stride))
  }

  get distance(): number {
    return this.settings.distance
  }

  /** See `ViewSettings`. */
  get bareFrom(): number {
    return this.settings.bareFrom
  }

  /** Follows the camera, a little per frame. Everything at once after a jump. */
  update(camera: Vector3): void {
    const { stride, margin } = this.settings
    const moved = Math.hypot(camera.x - this.last.x, camera.z - this.last.z)
    if (moved >= stride) {
      this.last.copy(camera)
      this.terrain.aim(camera.x, camera.z)
      for (const piece of this.pieces) this.follow(piece, camera)
    }
    this.terrain.build(moved > margin ? Infinity : this.settings.chunksPerFrame)
  }

  /** Loads another area while `draw` runs, for a picture where a pixel covers `scale` metres. */
  drawArea(area: Area, scale: number, draw: () => void): void {
    const box = new Box3(new Vector3(area.left, -Infinity, area.top), new Vector3(area.right, Infinity, area.bottom))
    // From very high, a road is thinner than a dot: only the ground and the lakes (`userData.isVast`), or some squares would have trees and others not.
    const pieces = [...this.pieces]
    const [shown, hidden] = [pieces.filter(({ mesh, sphere }) => (scale <= this.settings.bareFrom || mesh.userData.isVast) && box.intersectsSphere(sphere)), pieces.filter(({ isLoaded }) => isLoaded)]
    for (const { mesh } of hidden) mesh.removeFromParent()
    for (const { mesh, parent } of shown) parent.add(mesh)
    this.terrain.drawArea(area, scale, draw)
    for (const { mesh, isLoaded } of shown) if (!isLoaded) unload(mesh)
    for (const { mesh, parent } of hidden) parent.add(mesh)
  }

  /** Puts everything back in the scene, for whoever cleans it up. */
  dispose(): void {
    for (const { mesh, parent } of this.pieces) parent.add(mesh)
  }

  private setLoaded(piece: Piece, isLoaded: boolean): void {
    if (piece.isLoaded === isLoaded) return
    piece.isLoaded = isLoaded
    if (isLoaded) piece.parent.add(piece.mesh)
    else unload(piece.mesh)
  }
}

/** Frees the graphics card. Three.js sends the mesh again if it is ever drawn. */
function unload(mesh: Mesh): void {
  mesh.removeFromParent()
  if (!(mesh instanceof InstancedMesh)) mesh.geometry.dispose() // the trees share theirs
}

function sphereOf(mesh: Mesh): Sphere {
  if (mesh instanceof InstancedMesh) {
    if (!mesh.boundingSphere) mesh.computeBoundingSphere() // its owner may have hidden some instances since
    return mesh.boundingSphere!.clone().applyMatrix4(mesh.matrixWorld)
  }
  mesh.geometry.computeBoundingSphere()
  return mesh.geometry.boundingSphere!.clone().applyMatrix4(mesh.matrixWorld)
}

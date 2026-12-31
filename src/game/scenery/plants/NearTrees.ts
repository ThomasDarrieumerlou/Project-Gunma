import { Group, InstancedBufferAttribute, InstancedMesh, MathUtils, Vector3, type PerspectiveCamera } from 'three'
import { createCloseTreeMaterial, treeState } from './treeMaterials'
import { TREE_SHAPES, treeShapes } from './treeShapes'

const CELL = 24 // metres
const STRIDE = 4 // metres driven before looking again at which trees are close
const TURN = 0.17 // radians the camera turns before the same
const ROOM = 512 // trees of a shape at first: more is made when needed
const AROUND = 7 // metres: the branches of a tree beside the camera are seen, even if its trunk is not

/** The trees around the camera, with their real branches. The forest itself keeps a picture of each, that hides when its tree is here. */
export class NearTrees {
  readonly root = new Group()
  private readonly meshes: InstancedMesh[]
  /** Trees of a square of the map: a mesh of the forest, and the numbers of its trees that stand there. */
  private readonly cells = new Map<number, { forest: InstancedMesh; trees: number[] }[]>()
  private readonly counts = new Uint32Array(TREE_SHAPES.length)
  private readonly forward = new Vector3()
  private last = { x: Infinity, z: 0, way: 0, half: 0 }

  constructor(private readonly reach: number) {
    const material = createCloseTreeMaterial()
    this.meshes = TREE_SHAPES.map((shape) => {
      const mesh = new InstancedMesh(treeShapes[shape].build(), material, 0)
      setRoom(mesh, ROOM)
      mesh.frustumCulled = false
      mesh.matrixAutoUpdate = false
      return mesh
    })
    this.root.add(...this.meshes)
    treeState.viewer.value.w = reach
  }

  /** Some of the forest. Gives what forgets it. */
  add(forest: InstancedMesh): () => void {
    const own = new Map<number, number[]>()
    const { array } = forest.instanceMatrix
    for (let i = 0; i < forest.count; i++) {
      const key = keyOf(Math.floor(array[16 * i + 12]! / CELL), Math.floor(array[16 * i + 14]! / CELL))
      const trees = own.get(key)
      if (trees) trees.push(i)
      else own.set(key, [i])
    }
    for (const [key, trees] of own) this.cells.set(key, [...(this.cells.get(key) ?? []), { forest, trees }])
    this.last.x = Infinity
    return () => {
      for (const key of own.keys()) {
        const rest = this.cells.get(key)!.filter((some) => some.forest !== forest)
        if (rest.length) this.cells.set(key, rest)
        else this.cells.delete(key)
      }
      this.last.x = Infinity
    }
  }

  /** Only those in front of the camera. */
  update(camera: PerspectiveCamera): void {
    const { x, y, z } = camera.position
    treeState.viewer.value.set(x, y, z, this.reach)
    const forward = camera.getWorldDirection(this.forward)
    const way = Math.atan2(forward.x, forward.z)
    // Looking up or down, it sees wider around.
    const half = Math.atan(Math.tan(MathUtils.degToRad(camera.fov / 2)) * camera.aspect) + Math.asin(Math.min(1, Math.abs(forward.y)))
    const { last } = this
    const turned = Math.abs(MathUtils.euclideanModulo(way - last.way + Math.PI, 2 * Math.PI) - Math.PI)
    if (Math.hypot(x - last.x, z - last.z) < STRIDE && turned < TURN && half < last.half + 0.1) return
    this.last = { x, z, way, half }
    const widest = Math.cos(Math.min(Math.PI, half + TURN + 0.1))
    const [aheadX, aheadZ] = [Math.sin(way), Math.cos(way)]
    const { counts, meshes } = this
    counts.fill(0)
    const reach = this.reach + STRIDE
    const [left, right, top, bottom] = [x - reach, x + reach, z - reach, z + reach].map((at) => Math.floor(at / CELL)) as [number, number, number, number]
    for (let col = left; col <= right; col++) {
      for (let row = top; row <= bottom; row++) {
        for (const { forest, trees } of this.cells.get(keyOf(col, row)) ?? []) {
          const [places, looks] = [forest.instanceMatrix.array, forest.instanceColor!.array]
          for (const i of trees) {
            const [dx, dz] = [places[16 * i + 12]! - x, places[16 * i + 14]! - z]
            const away = Math.sqrt(dx * dx + dz * dz)
            if (away > reach || (away > AROUND + STRIDE && dx * aheadX + dz * aheadZ < widest * away - AROUND)) continue
            const shape = looks[4 * i]!
            const at = counts[shape]!++
            const mesh = meshes[shape]!
            if (at >= mesh.instanceMatrix.count) setRoom(mesh, 2 * at)
            for (let k = 0; k < 16; k++) mesh.instanceMatrix.array[16 * at + k] = places[16 * i + k]!
            for (let k = 0; k < 4; k++) mesh.instanceColor!.array[4 * at + k] = looks[4 * i + k]!
          }
        }
      }
    }
    meshes.forEach((mesh, shape) => {
      mesh.count = counts[shape]!
      mesh.visible = mesh.count > 0
      for (const [buffer, size] of [[mesh.instanceMatrix, 16], [mesh.instanceColor!, 4]] as const) {
        buffer.clearUpdateRanges()
        buffer.addUpdateRange(0, size * mesh.count)
        buffer.needsUpdate = true
      }
    })
  }

  /** Pictures only while `draw` runs, for another eye than the camera. */
  hideFor(draw: () => void): void {
    const { value } = treeState.viewer
    value.w = 0
    this.root.visible = false
    draw()
    this.root.visible = true
    value.w = this.reach
  }
}

/** Makes room for more instances, and keeps those it has. */
function setRoom(mesh: InstancedMesh, count: number): void {
  const [places, looks] = [new Float32Array(16 * count), new Uint8Array(4 * count)]
  if (mesh.instanceColor) {
    places.set(mesh.instanceMatrix.array)
    looks.set(mesh.instanceColor.array)
    mesh.dispose() // frees the old ones on the graphics card
  }
  mesh.instanceMatrix = new InstancedBufferAttribute(places, 16)
  mesh.instanceColor = new InstancedBufferAttribute(looks, 4, true)
}

const SPAN = 1 << 16
const keyOf = (col: number, row: number) => (col + SPAN / 2) * SPAN + row + SPAN / 2

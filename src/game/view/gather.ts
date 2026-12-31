import { BufferAttribute, BufferGeometry, Group, InstancedMesh, Matrix4, Mesh, type Material, type Object3D, type TypedArray } from 'three'

/** Part of a mesh, made of one material. */
interface Piece {
  geometry: BufferGeometry
  /** In its index, or in its points without one. */
  start: number
  count: number
}

/**
 * The same picture with far fewer orders to the graphics card: what is made of the same material becomes one mesh.
 * For scenery that never moves and stands close together, such as a square of the map.
 */
export function* gather(roots: Object3D[]): Generator<Object3D> {
  const pieces = new Map<string, { material: Material; order: number; list: Piece[] }>()
  const kept: Object3D[] = []
  const still = new Matrix4()
  for (const root of roots) {
    root.updateMatrixWorld(true)
    root.traverse((object) => {
      if (object instanceof Group) return
      if (!(object instanceof Mesh) || object instanceof InstancedMesh || !object.matrixWorld.equals(still)) {
        kept.push(object)
        return
      }
      const geometry = object.geometry as BufferGeometry
      const all = geometry.index?.count ?? geometry.getAttribute('position').count
      const parts = Array.isArray(object.material) ? geometry.groups.map(({ start, count, materialIndex }) => ({ start, count, material: (object.material as Material[])[materialIndex!]! })) : [{ start: 0, count: all, material: object.material as Material }]
      const layout = Object.entries(geometry.attributes).map(([name, { array, itemSize, normalized }]) => [name, array.constructor.name, itemSize, normalized].join()).sort().join(';')
      for (const { start, count, material } of parts) {
        const key = [material.uuid, object.renderOrder, layout].join('|')
        const same = pieces.get(key) ?? { material, order: object.renderOrder, list: [] }
        same.list.push({ geometry, start, count })
        pieces.set(key, same)
      }
    })
  }
  yield* kept
  for (const { material, list, order } of pieces.values()) {
    const mesh = new Mesh(join(list), material)
    mesh.renderOrder = order
    yield mesh
  }
}

/** One geometry out of many, with only the points in use. */
function join(pieces: Piece[]): BufferGeometry {
  const indices = new Uint32Array(pieces.reduce((sum, { count }) => sum + count, 0))
  let [at, points] = [0, 0]
  const used = pieces.map(({ geometry, start, count }) => {
    const { index } = geometry
    const places = new Int32Array(geometry.getAttribute('position').count).fill(-1)
    const from: number[] = []
    for (let k = start; k < start + count; k++) {
      const i = index ? index.array[k]! : k
      if (places[i] === -1) {
        places[i] = points++
        from.push(i)
      }
      indices[at++] = places[i]!
    }
    return from
  })
  const joined = new BufferGeometry().setIndex(new BufferAttribute(points < 65536 ? Uint16Array.from(indices) : indices, 1))
  for (const [name, { array, itemSize, normalized }] of Object.entries(pieces[0]!.geometry.attributes)) {
    const values = new (array.constructor as new (length: number) => TypedArray)(points * itemSize)
    let k = 0
    pieces.forEach(({ geometry }, p) => {
      const source = geometry.getAttribute(name).array
      for (const i of used[p]!) for (let c = 0; c < itemSize; c++) values[k++] = source[i * itemSize + c]!
    })
    joined.setAttribute(name, new BufferAttribute(values, itemSize, normalized))
  }
  return joined
}

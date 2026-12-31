import { BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, MeshStandardMaterial } from 'three'
import type { MapData } from '../track'
import { squareOf, type Plan } from './plots'

/** Lakes and streams. The squares of a lake overlap the shore a little: the ground draws the exact shoreline. */
export function planWater({ water, streams, terrain }: MapData): Plan & { lakes: Mesh[] } {
  const { cell, originX, originZ } = terrain
  const material = new MeshStandardMaterial({ color: 0x16304a, roughness: 0.25, metalness: 0.35, side: DoubleSide, dithering: true })
  const create = (positions: number[], indices: number[]) => {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    return new Mesh(geometry, material)
  }
  const lakes = water.map(({ level, strips }) => {
    const positions: number[] = []
    const indices: number[] = []
    for (const [row, from, to] of strips) {
      const a = positions.length / 3
      const [left, right] = [originX + from * cell, originX + to * cell]
      const [near, far] = [originZ + row * cell, originZ + (row + 1) * cell]
      positions.push(left, level, near, left, level, far, right, level, near, right, level, far)
      indices.push(a, a + 1, a + 2, a + 2, a + 1, a + 3)
    }
    const lake = create(positions, indices)
    lake.userData.isVast = true
    return lake
  })
  const flow = (strips: MapData['streams']) => {
    const positions: number[] = []
    const indices: number[] = []
    for (const strip of strips) {
      strip.forEach(([ax, az, bx, bz, height], i) => {
        const a = positions.length / 3
        positions.push(ax, height, az, bx, height, bz)
        if (i < strip.length - 1) indices.push(a, a + 1, a + 2, a + 2, a + 1, a + 3)
      })
    }
    return create(positions, indices)
  }
  const plots = [...Map.groupBy(streams.filter(({ length }) => length > 1), ([first]) => squareOf(first![0], first![1]).join()).values()].map((strips) => ({ x: strips[0]![0]![0], z: strips[0]![0]![1], build: () => [flow(strips)] }))
  return { plots, lakes, materials: [material] }
}

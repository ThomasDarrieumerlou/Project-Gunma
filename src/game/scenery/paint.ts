import { BufferGeometry, Float32BufferAttribute } from 'three'

const ABOVE = 0.02 // metres over the asphalt

/** Painted lines, each along a list of points of the ground. */
export function createPaint(lines: [x: number, y: number, z: number][][], width: number): BufferGeometry {
  const positions: number[] = []
  const indices: number[] = []
  for (const line of lines) {
    line.forEach(([x, y, z], i) => {
      const [ax, , az] = line[Math.max(0, i - 1)]!
      const [bx, , bz] = line[Math.min(line.length - 1, i + 1)]!
      const across = width / 2 / (Math.hypot(bx - ax, bz - az) || 1)
      const [dx, dz] = [-(bz - az) * across, (bx - ax) * across]
      const a = positions.length / 3
      positions.push(x - dx, y + ABOVE, z - dz, x + dx, y + ABOVE, z + dz)
      if (i < line.length - 1) indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    })
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

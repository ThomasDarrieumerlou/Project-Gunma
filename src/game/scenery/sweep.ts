import { BufferGeometry, Float32BufferAttribute } from 'three'
import type { Track } from '../track'

/** A line across the road: metres to the right of the centre, metres above the surface. */
export type Section = [offset: number, height: number][]

/** Pulls a section along the road. Every section must have the same number of points. */
export function sweep(track: Track, from: number, to: number, sectionAt: (i: number) => Section): BufferGeometry {
  const positions: number[] = []
  const indices: number[] = []
  for (let i = from; i <= to; i++) {
    const section = sectionAt(i)
    for (const [offset, height] of section) positions.push(...track.pointAt(i, offset, height))
    if (i === to) break
    const ring = section.length
    for (let k = 0; k < ring - 1; k++) {
      const a = (i - from) * ring + k
      indices.push(a, a + 1, a + ring, a + 1, a + ring + 1, a + ring)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

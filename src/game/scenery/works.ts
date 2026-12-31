import { BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshLambertMaterial } from 'three'
import type { Works } from '../clutter/placing'
import { worksSettings } from '../clutter/settings'
import { POINT_SPACING } from '../track'

const ABOVE = 0.025 // metres over the asphalt: over the lines, that are not painted yet
const MARGIN = 0.35

/** The lane being laid again: fresh black asphalt, between the two barricades. */
export function createWorks(all: Works[]): Group {
  const group = new Group()
  const material = new MeshLambertMaterial({ color: 0x1c1d20, dithering: true })
  const taper = worksSettings.taper / POINT_SPACING
  for (const { track, from, to, side } of all) {
    const positions: number[] = []
    const indices: number[] = []
    for (let i = from + taper + 1; i < to - taper; i++) {
      const far = side * (track.carriageways[i]! / 2 + 0.1)
      const [left, right] = [side * MARGIN, far].sort((a, b) => a - b) as [number, number]
      positions.push(...track.pointAt(i, left, ABOVE), ...track.pointAt(i, right, ABOVE))
      const corner = positions.length / 3 - 2
      if (corner) indices.push(corner - 2, corner - 1, corner, corner - 1, corner + 1, corner)
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    group.add(new Mesh(geometry, material))
  }
  return group
}

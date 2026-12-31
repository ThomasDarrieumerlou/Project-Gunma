import { BoxGeometry, Matrix4, MeshBasicMaterial } from 'three'
import { expect, it } from 'vitest'
import { scatter, SQUARE } from './instances'

it('puts each thing in the mesh of its square, and tells where', () => {
  const places = Array.from({ length: 60 }, (_, i) => new Matrix4().setPosition((i % 7) * 211 - 600, i, (i % 5) * 307 - 700))
  const { meshes, parts } = scatter(new BoxGeometry(), new MeshBasicMaterial(), places)
  expect(meshes.reduce((sum, { count }) => sum + count, 0)).toBe(places.length)
  places.forEach((place, i) => {
    const found = new Matrix4()
    parts[i]!.mesh.getMatrixAt(parts[i]!.index, found)
    expect(found.elements[13]).toBe(i)
    expect(found.elements[12]).toBeCloseTo(place.elements[12]!)
  })
  for (const { boundingSphere } of meshes) expect(boundingSphere!.radius).toBeLessThan(SQUARE)
})

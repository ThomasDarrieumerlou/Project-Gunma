import { BoxGeometry, Group, InstancedMesh, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3, type BufferGeometry } from 'three'
import { expect, it } from 'vitest'
import { gather } from './gather'

/** Middle of each triangle, whatever the mesh: what the eye sees. */
function trianglesOf(geometry: BufferGeometry, start = 0, count = geometry.index!.count): string[] {
  const position = geometry.getAttribute('position')
  return Array.from({ length: count / 3 }, (_, t) => {
    const middle = new Vector3()
    for (let c = 0; c < 3; c++) middle.add(new Vector3().fromBufferAttribute(position, geometry.index!.getX(start + 3 * t + c)))
    return middle.toArray().map((value) => value.toFixed(2)).join()
  })
}

it('draws the same triangles, of the same materials, with fewer meshes', () => {
  const [red, blue] = [new MeshBasicMaterial(), new MeshBasicMaterial()]
  const boxes = Array.from({ length: 40 }, (_, i) => {
    const geometry = new BoxGeometry(4, 4, 4).translate(i * 25, 0, 10)
    geometry.clearGroups()
    geometry.addGroup(0, 12, 0)
    geometry.addGroup(12, 24, 1)
    return new Mesh(geometry, [red, blue])
  })
  const turned = new Mesh(new PlaneGeometry(50, 50), red)
  turned.rotation.x = 1
  const trees = new InstancedMesh(new BoxGeometry(), red, 3)
  const expected = [red, blue].map((_, m) => boxes.flatMap(({ geometry }) => trianglesOf(geometry, m ? 12 : 0, m ? 24 : 12)).sort())

  const children = [...gather([new Group().add(...boxes), turned, trees])]
  expect(children).toContain(turned) // it has a place of its own
  expect(children).toContain(trees)
  const joined = children.filter((child): child is Mesh<BufferGeometry> => child instanceof Mesh && child !== turned && child !== trees)
  expect(joined.length).toBe(2)
  for (const [m, material] of [red, blue].entries()) expect(joined.filter((mesh) => mesh.material === material).flatMap(({ geometry }) => trianglesOf(geometry)).sort()).toEqual(expected[m])
})

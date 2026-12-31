import { BufferGeometry, Float32BufferAttribute, Mesh, type MeshLambertMaterial, type Object3D } from 'three'
import { MARKING } from '../roadStandards'
import { KERB, KERB_FACE, type PavementData } from '../track'
import type { Surface } from '../physics/World'
import { createPaint } from './paint'
import type { Plan, Plot } from './plots'
import { createAsphalt, createConcrete, createRoadPaint } from './surfaces'
import { paintSettings } from './surfaceSettings'
import type { Terrain } from './terrain'

const STEEP = 1.5 // rise per metre from which the ground is held by a concrete wall
const WALL_HEIGHT = 0.6 // metres: a smaller step is just earth

type Point = [x: number, y: number, z: number]

/** The paved surface beside the roads, the ground around it, and the lines that turn at junctions. */
export function planPavement({ tiles, rims, arcs }: PavementData, terrain: Terrain): Plan {
  const plots: Plot[] = []
  const plan = ([x, , z]: readonly number[], build: () => Iterable<Object3D>) => plots.push({ x: x!, z: z!, build })
  const asphalt = createAsphalt()
  const [concrete, wall] = [createConcrete('sidewalk'), createConcrete('concrete')]
  const white = createRoadPaint(paintSettings.white)
  const create = (positions: number[], indices: number[], materials: MeshLambertMaterial | MeshLambertMaterial[], solid: Surface, groups: number[] = []) => {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    geometry.setIndex(indices)
    let first = 0
    groups.forEach((count, material) => {
      if (count) geometry.addGroup(first, count, material)
      first += count
    })
    geometry.computeVertexNormals()
    const mesh = new Mesh(geometry, materials)
    mesh.userData.solid = solid
    return mesh
  }

  for (const { points, triangles } of tiles) plan(points[0]!, () => [create(points.flat(), triangles, asphalt, 'road')])

  for (const rim of rims) plan(rim[rim.length >> 1]!, function* () {
    // From the surface outwards: the kerb and the sidewalk if any, then the ground down or up to the terrain.
    const walk: number[] = []
    const ground: number[] = []
    const steps: number[] = []
    for (const [x, y, z, outX, outZ, width, walkway] of rim) {
      const raised = walkway > 0 ? KERB : 0
      const at = (out: number, height: number): Point => [x + outX * out, height, z + outZ * out]
      walk.push(...at(0, y - 0.02), ...at(KERB_FACE, y + raised), ...at(walkway, y + raised))
      const [farX, , farZ] = at(width, 0)
      const far = terrain.heightAt(farX, farZ)
      ground.push(...at(walkway, y + raised), ...at(width, far))
      steps.push(Math.abs(far - y - raised) / Math.max(0.1, width - walkway) > STEEP && Math.abs(far - y) > WALL_HEIGHT ? 1 : 0)
    }
    const strips = (row: number, isShown: (i: number) => boolean) =>
      rim.slice(1).flatMap((_, i) => (isShown(i)
        ? Array.from({ length: row - 1 }, (_, k) => i * row + k).flatMap((a) => [a, a + row, a + 1, a + 1, a + row, a + row + 1])
        : []))
    const paved = strips(3, (i) => rim[i]![6] > 0 && rim[i + 1]![6] > 0)
    if (paved.length) yield create(walk, paved, concrete, 'road')
    const [soft, hard] = [0, 1].map((kind) => strips(2, (i) => Math.max(steps[i]!, steps[i + 1]!) === kind)) as [number[], number[]]
    yield create(ground, [...soft, ...hard], [terrain.material, wall], 'ground', [soft.length, hard.length])
  })

  for (const arc of arcs) if (arc.length) plan(arc[0]!, () => [new Mesh(createPaint([arc], MARKING.edge.width), white)])
  return plots.length ? { plots, materials: [asphalt, concrete, wall, white] } : { plots }
}

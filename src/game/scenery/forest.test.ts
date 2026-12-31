import type { InstancedMesh } from 'three'
import { expect, it } from 'vitest'
import type { Branch, RoadData } from '../track'
import { Track } from '../track'
import { Canopy, PLANTS, Vegetation, type Plant } from '../vegetation'
import { createForest, forestSettings } from './forest'
import { Terrain } from './terrain'

const LENGTH = 400
const fill = <T>(value: T) => new Array<T>(LENGTH).fill(value)

/** Trees along 400 m of road through one kind of land. `heights`: what is measured from space. */
function treesIn(plant: Plant, branches: Branch[] = [], heights: ((x: number, z: number) => number) | null = null, more: Partial<RoadData> = {}) {
  const layout = { originX: -200, originZ: -600, cell: 4, cols: 100, rows: 200, minY: 0, scaleY: 1, holes: [] }
  const kinds = new Uint8Array(25 * 50).fill(PLANTS.indexOf(plant))
  const canopy = heights && new Canopy(layout, Uint8Array.from({ length: 100 * 200 }, (_, i) => heights(-200 + 4 * (i % 100), -600 + 4 * Math.floor(i / 100))))
  const terrain = new Terrain(layout, new Uint16Array(100 * 200), new Vegetation({ cell: 16, cols: 25, rows: 50, originX: -200, originZ: -600 }, kinds), canopy)
  const track = new Track({
    names: [], points: Array.from({ length: LENGTH }, (_, i) => [0, 0, -i]), halfWidths: fill(3), banks: fill(0), lanes: fill(2), lanesAhead: fill(1), laneWidths: fill(2.5), carriageways: fill(5),
    bays: [], sidewalks: [], gutters: [], roadsides: [], delineators: [], signs: [], lamps: [], crossings: [], stopLines: [], marks: [], noOvertaking: [], verges: { left: fill([]), right: fill([]) },
    rails: [], walls: [], tunnels: [], bridges: [], mouths: [], openLines: [], under: [], links: [], ...more,
  })
  const { children } = createForest([track], terrain, { guides: [], buildings: [], water: [], streams: [], pavement: { tiles: [], rims: [], arcs: [], rails: [] }, branches, sights: { pylons: [], spans: [], gates: [], falls: [], cliffs: [] } })
  const trees = (children as InstancedMesh[]).filter(({ userData }) => userData.solid === 'tree').flatMap((mesh) => Array.from({ length: mesh.count }, (_, i) => ({
    x: mesh.instanceMatrix.array[16 * i + 12]!, z: mesh.instanceMatrix.array[16 * i + 14]!, height: mesh.instanceMatrix.array[16 * i + 5]!, radius: mesh.instanceMatrix.array[16 * i]!, isLeafy: mesh.instanceColor!.getY(i) === 1,
  })))
  return { trees, leafy: trees.filter(({ isLeafy }) => isLeafy).length / trees.length, terrain }
}

it('plants what really grows there', () => {
  const [conifer, broadleaf, waste, orchard] = (['conifer', 'broadleaf', 'wasteland', 'orchard'] as const).map((plant) => treesIn(plant)) as [ReturnType<typeof treesIn>, ReturnType<typeof treesIn>, ReturnType<typeof treesIn>, ReturnType<typeof treesIn>]
  expect(treesIn('field').trees.length + treesIn('paddy').trees.length).toBe(0)
  expect(conifer.leafy).toBeLessThan(0.2)
  expect(broadleaf.leafy).toBeGreaterThan(0.8)
  expect(waste.trees.length).toBeLessThan(conifer.trees.length / 2)
  // In rows, each tree once.
  const space = 100 / Math.sqrt(forestSettings.groves.orchard!.perHectare)
  expect(orchard.trees.every(({ x, z }) => [x, z].every((at) => Math.abs((((at / space) % 1) + 1) % 1 - 0.5) < 1e-3))).toBe(true)
  expect(new Set(orchard.trees.map(({ x, z }) => `${x},${z}`)).size).toBe(orchard.trees.length)
  expect(Math.max(...orchard.trees.map(({ height }) => height))).toBeLessThan(5)
})

it('keeps the road clear, and lets the ground know its trees', () => {
  const { trees, terrain } = treesIn('broadleaf')
  expect(Math.min(...trees.filter(({ z }) => z < 0 && z > -396).map(({ x }) => Math.abs(x)))).toBeGreaterThan(5)
  const leafy = trees.find(({ isLeafy }) => isLeafy)!
  expect(terrain.surface.leafyAt(leafy.x, leafy.z)).toBeGreaterThan(0)
})

it('keeps the small roads clear, without a glade around them', () => {
  const branch: Branch = { road: 0, at: 200, side: 1, width: 4, surface: 'gravel', points: [[3, -200], [70, -200]] }
  const { trees } = treesIn('conifer', [branch])
  const beside = trees.filter(({ x }) => x > 10 && x < 70).map(({ z }) => Math.abs(z + 200))
  expect(Math.min(...beside)).toBeGreaterThanOrEqual(3)
  expect(Math.min(...beside)).toBeLessThan(10)
})

it('plants as many trees as there are on a hectare, fewer and wider ones further', () => {
  for (const plant of ['conifer', 'broadleaf'] as const) {
    const { trees } = treesIn(plant)
    const between = (from: number, to: number) => trees.filter(({ x, z }) => Math.abs(x) >= from && Math.abs(x) < to && z < -20 && z > -380)
    const perHectare = (from: number, to: number) => between(from, to).length / ((2 * (to - from) * 360) / 10_000)
    const wanted = forestSettings.groves[plant]!.perHectare
    expect(perHectare(9, 25) / wanted).toBeCloseTo(1, 0.8)
    expect(perHectare(42, 74) / wanted).toBeCloseTo(forestSettings.far.share, 0.8)
    const slender = (from: number, to: number) => between(from, to).filter(({ isLeafy }) => isLeafy === (plant === 'broadleaf')).map(({ height, radius }) => radius / height)
    expect(slender(45, 74)[0]! / slender(9, 24)[0]!).toBeCloseTo(forestSettings.far.wider, 2)
  }
})

it('follows what is measured from space: glades, and the height of the trees', () => {
  const { trees } = treesIn('wasteland', [], (x, z) => (x > 0 ? 0 : z < -200 ? 20 : 8))
  expect(trees.length).toBeGreaterThan(50)
  // At most just beside the road, for the leaves over it.
  expect(Math.max(...trees.map(({ x }) => x))).toBeLessThan(6.5)
  for (const { z, height } of trees) {
    if (Math.abs(z + 200) < 4) continue
    expect(height / (z < -200 ? 20 : 8)).toBeGreaterThanOrEqual(forestSettings.uneven[0]! - 1e-6)
    expect(height / (z < -200 ? 20 : 8)).toBeLessThanOrEqual(forestSettings.uneven[1]! + 1e-6)
  }
  expect(treesIn('field', [], () => 10).trees.length).toBeGreaterThan(50)
})

it('lets branches over the road, never a trunk nor a cedar, and keeps the signs in view', () => {
  const [round, cedar] = [treesIn('broadleaf').trees, treesIn('conifer').trees]
  expect(round.some(({ x, radius }) => Math.abs(x) - radius < 3)).toBe(true)
  for (const { x, z, radius, isLeafy } of cedar) if (!isLeafy && z < 0 && z > 1 - LENGTH) expect(Math.abs(x) - radius).toBeGreaterThan(3)
  const { trees } = treesIn('broadleaf', [], null, { signs: [{ at: 200, side: 1, facing: 1, kind: 'stop', reason: 'official' }] as unknown as RoadData['signs'] })
  expect(Math.min(...trees.filter(({ x, z }) => x > 0 && Math.abs(z + 200) < 15).map(({ x }) => x))).toBeGreaterThan(3.4 + 2.1 + forestSettings.lookout.depth - 0.5)
})

it('puts the trunk beside the road when the leaves seen from space are over it', () => {
  const { trees } = treesIn('broadleaf', [], () => 18)
  const over = (list: typeof trees) => list.filter(({ x, z, radius }) => z < 0 && z > 1 - LENGTH && Math.abs(x) - radius < 3.4).length
  expect(over(trees)).toBeGreaterThan(30) // 400 m of road
  expect(Math.min(...trees.filter(({ z }) => z < 0 && z > 1 - LENGTH).map(({ x }) => Math.abs(x)))).toBeGreaterThan(5.5)
  // Too low for a car: none.
  expect(over(treesIn('broadleaf', [], () => 8).trees)).toBe(0)
})

import { Group, InstancedMesh, PerspectiveCamera } from 'three'
import { expect, it } from 'vitest'
import { Pavement } from '../../pavement'
import { Track, type Branch, type RoadData } from '../../track'
import { PLANTS, Vegetation, type Plant } from '../../vegetation'
import { barenessOn } from '../../weather/seasons'
import { createForest } from '../forest'
import { Terrain } from '../terrain'
import { keptAt } from './Grass'
import { Meadow, type Tuft } from './meadow'
import { NearTrees } from './NearTrees'
import { grassSettings } from './plantSettings'
import { familyOf, TREE_SHAPES, treeShapes, undersideAt } from './treeShapes'

const LENGTH = 300
const fill = <T>(value: T) => new Array<T>(LENGTH).fill(value)

/** 300 m of straight road to the north through one kind of land. */
function createPlace(plant: Plant, more: Partial<RoadData> = {}, branches: Branch[] = []) {
  const layout = { originX: -200, originZ: -600, cell: 4, cols: 100, rows: 200, minY: 0, scaleY: 1, holes: [] }
  const terrain = new Terrain(layout, new Uint16Array(100 * 200), new Vegetation({ cell: 16, cols: 25, rows: 50, originX: -200, originZ: -600 }, new Uint8Array(25 * 50).fill(PLANTS.indexOf(plant))))
  const track = new Track({
    names: [], points: Array.from({ length: LENGTH }, (_, i) => [0, 0, -i]), halfWidths: fill(3), banks: fill(0), lanes: fill(2), lanesAhead: fill(1), laneWidths: fill(2.5), carriageways: fill(5),
    bays: [], sidewalks: [], gutters: [], roadsides: [], delineators: [], signs: [], lamps: [], crossings: [], stopLines: [], marks: [], noOvertaking: [], verges: { left: fill([]), right: fill([]) },
    rails: [], walls: [], tunnels: [], bridges: [], mouths: [], openLines: [], under: [], links: [], ...more,
  })
  const data = { guides: [], buildings: [], water: [], streams: [], pavement: { tiles: [], rims: [], arcs: [], rails: [] }, branches, sights: { pylons: [], spans: [], gates: [], falls: [], cliffs: [] } }
  return { terrain, track, data }
}

function grassIn(...place: Parameters<typeof createPlace>): (Tuft & { x: number; z: number })[] {
  const { terrain, track, data } = createPlace(...place)
  const meadow = new Meadow([track], terrain, new Pavement(data.pavement), data)
  const roads = meadow.roadsAround(-20, -170, 40)
  return Array.from({ length: 6000 }, (_, i) => {
    const [x, z] = [-20 + ((i * 0.618034) % 1) * 40, -170 + ((i * 0.754878) % 1) * 40]
    const tuft = meadow.growAt(x, z, roads, [(i * 0.569840) % 1, (i * 0.324718) % 1, (i * 0.819173) % 1])
    return tuft && { ...tuft, x, z }
  }).filter((tuft) => tuft !== null)
}

it('grows nothing on a road, low grass beside it and high grass further', () => {
  const tufts = grassIn('wasteland')
  expect(tufts.length).toBeGreaterThan(1000)
  expect(Math.min(...tufts.map(({ x }) => Math.abs(x)))).toBeGreaterThan(3.2)
  const beside = tufts.filter(({ x }) => Math.abs(x) < 3 + grassSettings.mown)
  expect(beside.length).toBeGreaterThan(50)
  expect(Math.max(...beside.map(({ height }) => height))).toBeLessThanOrEqual(grassSettings.blades.medium.height[1])
  expect(new Set(tufts.map(({ blade }) => blade))).toEqual(new Set(['medium', 'tall', 'susuki']))
  expect(Math.min(...tufts.filter(({ blade }) => blade === 'susuki').map(({ x }) => Math.abs(x)))).toBeGreaterThan(3 + grassSettings.susukiFrom)
})

it('mows the villages, and leaves the fields, tunnels, bridges and small roads alone', () => {
  const side = { from: 0, to: LENGTH - 1, soil: 'grass', drain: null, wall: 'concrete', isTown: true } as const
  expect(new Set(grassIn('none', { roadsides: [{ ...side, side: 1 }, { ...side, side: -1 }] }).filter(({ x }) => Math.abs(x) < 19).map(({ blade }) => blade))).toEqual(new Set(['short']))
  expect(Math.max(...grassIn('paddy').map(({ x }) => Math.abs(x)))).toBeLessThan(6.5)
  expect(grassIn('none', { bridges: [{ from: 100, to: 200 }] as RoadData['bridges'] }).filter(({ x }) => Math.abs(x) < 15)).toEqual([])
  const branch: Branch = { road: 0, at: 150, side: 1, width: 4, surface: 'gravel', points: [[3, -150], [70, -150]] }
  expect(Math.min(...grassIn('none', {}, [branch]).filter(({ x }) => x > 4).map(({ z }) => Math.abs(z + 150)))).toBeGreaterThan(2)
})

it('thins out the grass until none is left', () => {
  expect([0, 0.4, 1, 2].map(keptAt)).toEqual([1, 1, 0, 0])
  for (let gone = 0; gone < 1; gone += 0.05) expect(keptAt(gone + 0.05)).toBeLessThanOrEqual(keptAt(gone))
})

it('keeps every leaf inside its tree, and above the height left free over a road', () => {
  for (const shape of TREE_SHAPES) {
    const { position, leaf } = treeShapes[shape].build().attributes as Record<string, import('three').BufferAttribute>
    for (let i = 0; i < position!.count; i++) {
      const [x, y, z] = [position!.getX(i), position!.getY(i), position!.getZ(i)]
      expect(Math.hypot(x, z)).toBeLessThanOrEqual(1.001)
      expect(y).toBeLessThanOrEqual(1)
      if (['round', 'birch'].includes(familyOf(shape)) && leaf!.getX(i)) expect(y).toBeGreaterThan(undersideAt(Math.hypot(x, z)))
    }
  }
})

it('gives real branches to the close trees in front of the camera only', () => {
  const { terrain, track, data } = createPlace('conifer')
  const forest = createForest([track], terrain, data)
  const near = new NearTrees(40)
  const forget = forest.children.map((trees) => near.add(trees as InstancedMesh))
  const camera = new PerspectiveCamera(60, 1.6)
  camera.position.set(0, 1.5, -150)
  camera.updateMatrixWorld() // it looks north
  near.update(camera)
  const shown = (near.root as Group).children.flatMap((mesh) => (mesh instanceof InstancedMesh ? Array.from({ length: mesh.count }, (_, i) => [mesh.instanceMatrix.array[16 * i + 12]!, mesh.instanceMatrix.array[16 * i + 14]!] as const) : []))
  expect(shown.length).toBeGreaterThan(20)
  for (const [x, z] of shown) {
    expect(Math.hypot(x, z + 150)).toBeLessThan(45)
    expect(z).toBeLessThan(-150 + 15)
  }
  for (const undo of forget) undo()
  near.update(camera)
  expect(near.root.children.every(({ visible }) => !visible)).toBe(true)
})

it('has bare trees in winter, and leaves in summer', () => {
  expect([20, 205, 305].map(barenessOn)).toEqual([1, 0, 0])
  for (let day = 1; day < 365; day++) expect(Math.abs(barenessOn(day + 1) - barenessOn(day))).toBeLessThan(0.08)
})

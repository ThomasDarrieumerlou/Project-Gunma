import { InstancedMesh, LineSegments, Mesh } from 'three'
import { expect, it } from 'vitest'
import { createGates, createPylons, createRocks } from './sights'
import { Terrain } from './terrain'

const terrain = new Terrain({ originX: -500, originZ: -500, cell: 10, cols: 200, rows: 200, minY: 100, scaleY: 1, holes: [] }, new Uint16Array(200 * 200))

it('hangs the cables straight from an arm to the same arm, even when two lines meet head to tail', () => {
  const pylons = [{ at: [0, 0], angle: 0, height: 40 }, { at: [300, 0], angle: Math.PI, height: 40 }] as Parameters<typeof createPylons>[0]['pylons']
  const { children } = createPylons({ pylons, spans: [[0, 1]] }, terrain)
  const cables = children.find((child) => child instanceof LineSegments)!.geometry.getAttribute('position')
  let lowest = Infinity
  for (let i = 0; i < cables.count; i += 20) {
    expect(cables.getZ(i)).toBeCloseTo(cables.getZ(i + 19), 3) // along x: no cable crosses the line
    for (let k = i; k < i + 20; k++) lowest = Math.min(lowest, cables.getY(k))
  }
  expect(lowest).toBeGreaterThan(110) // above the ground
  expect(lowest).toBeLessThan(100 + 0.68 * 40)
  expect(children.reduce((sum, child) => sum + (child instanceof InstancedMesh ? child.count : 0), 0)).toBe(2)
})

it('stands a torii across its way, solid, and high enough for a car', () => {
  const [gate] = createGates([{ at: [0, 0], angle: Math.PI / 2, width: 8, isStone: false }], terrain).children as Mesh[]
  gate!.geometry.computeBoundingBox()
  const box = gate!.geometry.boundingBox!.clone().applyMatrix4(gate!.matrixWorld.multiplyMatrices(gate!.matrix, gate!.matrixWorld.identity()))
  expect(gate!.userData.solid).toBe('wall')
  expect(box.max.x - box.min.x).toBeGreaterThan(8) // its way goes south: it spreads from west to east
  expect(box.max.z - box.min.z).toBeLessThan(2)
  expect(box.max.y).toBeGreaterThan(106)
})

it('draws the rocks of a place together', () => {
  const { children } = createRocks([[0, 0, 0], [10, 0, 1], [400, 0, 0]], terrain)
  expect((children as InstancedMesh[]).map(({ count }) => count).sort()).toEqual([1, 2])
})

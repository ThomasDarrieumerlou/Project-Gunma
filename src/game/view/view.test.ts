import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Vector3 } from 'three'
import { expect, it } from 'vitest'
import { Terrain } from '../scenery/terrain'
import type { Track } from '../track'
import { Resolution } from './Resolution'
import { viewSettings } from './settings'
import { View } from './View'

const CELL = 4
const COLS = 1001 // 4 km
const ROWS = 199 // not a round number of chunks

/** Hills, and a road straight to the east along z = 400. */
function setUp(holes: number[] = []) {
  const samples = Uint16Array.from({ length: COLS * ROWS }, (_, i) => 500 + 300 * Math.sin((i % COLS) / 7) * Math.cos(Math.floor(i / COLS) / 5))
  const terrain = new Terrain({ originX: 0, originZ: 0, cell: CELL, cols: COLS, rows: ROWS, minY: 0, scaleY: 0.05, holes }, samples)
  const points = Array.from({ length: 4000 }, (_, i) => [i, 0, 400])
  const track = { points, left: points.map(() => 3), right: points.map(() => 3) } as unknown as Track
  const houses = [100, 1500, 3900].map((x) => {
    const house = new Mesh(new BoxGeometry(10, 10, 10).translate(x, 0, 400), new MeshBasicMaterial())
    house.userData.freed = 0
    house.geometry.addEventListener('dispose', () => house.userData.freed++)
    return house
  })
  const scenery = new Group().add(...houses)
  return { terrain, houses, view: new View(terrain, [track], [scenery]) }
}
const isDrawn = (mesh: Mesh) => mesh.parent !== null

it('loads what is around the camera only, and frees the rest', () => {
  const { view, houses } = setUp()
  view.update(new Vector3(100, 0, 400))
  expect(houses.map(isDrawn)).toEqual([true, false, false])
  const reach = Math.max(...(view.terrain.root.children as Mesh[]).map(({ geometry }) => (geometry.computeBoundingBox(), geometry.boundingBox!.min.x)))
  expect(reach).toBeGreaterThan(1000 - 32 * CELL) // the start of the last chunk within 900 m of the camera
  expect(reach).toBeLessThanOrEqual(1000)

  view.update(new Vector3(3900, 0, 400)) // a jump: everything at once
  expect(houses.map(isDrawn)).toEqual([false, false, true])
  expect(houses[0]!.userData.freed).toBeGreaterThan(0)
  expect((view.terrain.root.children as Mesh[]).every(({ geometry }) => (geometry.computeBoundingBox(), geometry.boundingBox!.max.x > 2700))).toBe(true)
})

it('never lacks ground ahead at full speed, with a few chunks per frame', () => {
  const { view } = setUp()
  const x = (mesh: Mesh) => (mesh.geometry.computeBoundingBox(), mesh.geometry.boundingBox!.max.x)
  view.update(new Vector3(100, 0, 400))
  for (let at = 100; at < 2500; at += 70 / 30) { // 250 km/h, 30 frames per second
    view.update(new Vector3(at, 0, 400))
    if (at % 50 < 3) expect(Math.max(...(view.terrain.root.children as Mesh[]).map(x))).toBeGreaterThan(at + viewSettings.distance - viewSettings.stride - 5)
  }
  expect(view.terrain.root.children.length).toBeLessThan(200)
})

it('draws the far ground with fewer triangles, but not beside a road', () => {
  const { view } = setUp()
  view.update(new Vector3(2000, 0, 400))
  const chunks = (view.terrain.root.children as Mesh[]).map(({ geometry }) => geometry)
  const triangles = chunks.map(({ index }) => index!.count / 3)
  expect(triangles.reduce((sum, count) => sum + count)).toBeLessThan(chunks.length * 2048 * 0.7)
  chunks.forEach((geometry, i) => {
    geometry.computeBoundingBox()
    const { min, max } = geometry.boundingBox!
    if (min.z < 400 && max.z > 400) expect(triangles[i]).toBe(2048)
  })
})

it('leaves no gap between a fine piece of ground and a coarse one', () => {
  const { terrain } = setUp()
  const size = 32
  for (const step of [1, 2, 4, 8]) {
    const { index, attributes } = terrain.createChunk(32, 32, size, step)
    const spot = (i: number) => new Vector3().fromBufferAttribute(attributes.position!, index!.getX(i))
    let area = 0
    const edges = new Set<number>()
    for (let i = 0; i < index!.count; i += 3) {
      const [a, b, c] = [spot(i), spot(i + 1), spot(i + 2)]
      const flat = ((b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z)) / 2
      expect(flat).toBeGreaterThan(0) // all face up
      area += flat
      for (const p of [a, b, c]) {
        expect(p.y).toBeCloseTo(terrain.heightAt(p.x, p.z), 3)
        if (p.x === 32 * CELL) edges.add(p.z)
      }
    }
    expect(area).toBeCloseTo((size * CELL) ** 2) // covered once, entirely
    expect(edges.size).toBe(size + 1)
  }
})

it('covers the end of the map and leaves its holes open', () => {
  const { terrain } = setUp([40 * COLS + 40])
  expect(terrain.createChunk(32, 32, 32, 4).index!.count / 3).toBe(2 * (32 * 32 - 1))
  const last = terrain.createChunk(992, 192, 32, 4) // 8 by 6 squares
  last.computeBoundingBox()
  expect(last.boundingBox!.max.toArray()).toEqual([4000, expect.any(Number), 792])
})

it('shows another area for the map, then puts everything back', () => {
  const { view, houses } = setUp()
  view.update(new Vector3(100, 0, 400))
  const before = [...view.terrain.root.children]
  let drawn = 0
  view.drawArea({ left: 1400, right: 1600, top: 300, bottom: 500 }, 1, () => {
    drawn = view.terrain.root.children.filter(({ visible }) => visible).length
    expect(houses.map(isDrawn)).toEqual([false, true, false])
  })
  expect(drawn).toBeGreaterThan(3)
  expect(drawn).toBeLessThan(12)
  expect(view.terrain.root.children).toEqual(before)
  expect(before.every(({ visible }) => visible)).toBe(true)
  expect(houses.map(isDrawn)).toEqual([true, false, false])
})

it('lowers the resolution when late, raises it later, and does not swing', () => {
  const resolution = new Resolution({ target: 50, levels: [1, 0.85, 0.7], maxRatio: 2 })
  const run = (seconds: number, fps: () => number) => {
    let changes = 0
    for (let t = 0; t < seconds; ) {
      const delta = 1 / fps()
      if (resolution.update(delta)) changes++
      t += delta
    }
    return changes
  }
  run(3, () => 30)
  expect(resolution.share).toBe(0.7)
  const crawling = new Resolution({ target: 50, levels: [1, 0.85, 0.7], maxRatio: 2 })
  for (let i = 0; i < 10; i++) crawling.update(0.4) // two pictures per second: no pause, a card that cannot follow
  expect(crawling.share).toBe(0.7)
  resolution.update(5) // back from a pause
  run(60, () => 60)
  expect(resolution.share).toBe(1)
  // A card that holds 60 only below full size.
  expect(run(300, () => (resolution.share === 1 ? 40 : 60))).toBeLessThan(12)
})

it('asks the graphics card before it changes the resolution', () => {
  const resolution = new Resolution({ target: 57, levels: [1, 0.85, 0.7, 0.55], maxRatio: 2 })
  /** `full`: milliseconds of the card for a sharp picture. */
  const run = (seconds: number, full: number, cpu = 0) => {
    let changes = 0
    for (let t = 0; t < seconds; ) {
      const graphics = full * (0.4 + 0.6 * resolution.share ** 2)
      const delta = Math.max(1000 / 60, graphics, cpu) / 1000
      if (resolution.update(delta, graphics)) changes++
      t += delta
    }
    return changes
  }
  expect(run(10, 9, 25)).toBe(0) // the processor is late: a blurred picture would not help
  expect(run(3, 20)).toBe(1) // at once to the one that fits
  expect(resolution.share).toBe(0.7)
  expect(run(300, 20)).toBe(0) // never tries what it knows to be too much
  run(20, 10)
  expect(resolution.share).toBe(1)
})

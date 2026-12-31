import { Mesh } from 'three'
import { expect, it } from 'vitest'
import { RoadNetwork } from '../network'
import type { Branch, RoadData, Track } from '../track'
import { createBranches, resample } from './branches'
import { Terrain } from './terrain'

it('walks a small road at a steady pace, from a little before its start', () => {
  const spots = resample([[0, 0], [6, 0], [6, 6]], 2, 2)
  expect(spots[0]).toEqual([-2, 0, 1, 0])
  expect(spots.map(([x, z]) => [x, z]).slice(-2)).toEqual([[6, 4], [6, 6]])
})

it('lies on the ground and slips under the road', () => {
  const count = 200
  const fill = <T>(value: T) => new Array<T>(count).fill(value)
  // The road is 1 m above a flat terrain. Its verges come down to it.
  const road: RoadData = {
    names: [{ from: 0, name: 'Test' }], points: Array.from({ length: count }, (_, i) => [0, 1, -i]),
    halfWidths: fill(3), banks: fill(0), lanes: fill(2), lanesAhead: fill(1), laneWidths: fill(3), carriageways: fill(6),
    bays: [], sidewalks: [], gutters: [], roadsides: [], delineators: [], crossings: [], stopLines: [], marks: [], noOvertaking: [], signs: [], lamps: [],
    verges: { left: fill([]), right: fill([0, -50, -100]) },
    rails: [], walls: [], tunnels: [], bridges: [], mouths: [], openLines: [], under: [], links: [],
  }
  const { tracks } = new RoadNetwork([road])
  const terrain = new Terrain({ originX: -200, originZ: -300, cell: 4, cols: 100, rows: 100, minY: 0, scaleY: 1, holes: [] }, new Uint16Array(100 * 100))
  const branch: Branch = { road: 0, at: 100, side: 1, width: 4, surface: 'gravel', points: [[3.4, -100], [40, -100]] }
  const [mesh] = createBranches([branch], tracks, terrain).children as Mesh[]
  const position = mesh!.geometry.getAttribute('position')
  for (let i = 0; i < position.count; i++) {
    const [x, y] = [position.getX(i), position.getY(i)]
    if (x < 3.3) expect(y).toBeLessThan(1)
    else if (x > 8) expect(y).toBeCloseTo(0.08)
    else expect(y).toBeLessThanOrEqual(1.09)
  }
  // Seen from above.
  expect(mesh!.geometry.getAttribute('normal').getY(position.count - 3)).toBeGreaterThan(0.9)
})

it('goes into a bank beside its mouth instead of climbing it', () => {
  // Flat ground, with a 6 m step along one side of the small road.
  const heights = new Uint16Array(100 * 100)
  for (let row = 0; row < 100; row++) for (let col = 0; col < 100; col++) heights[row * 100 + col] = -300 + 4 * row < -103 ? 6 : 0
  const terrain = new Terrain({ originX: -200, originZ: -300, cell: 4, cols: 100, rows: 100, minY: 0, scaleY: 1, holes: [] }, heights)
  const far = { groundBeside: () => null } as unknown as Track
  const [mesh] = createBranches([{ road: 0, at: 0, side: 1, width: 4, surface: 'asphalt', points: [[0, -100], [30, -100]] }], [far], terrain).children as Mesh[]
  mesh!.geometry.computeBoundingBox()
  expect(mesh!.geometry.boundingBox!.max.y).toBeLessThan(2)
})

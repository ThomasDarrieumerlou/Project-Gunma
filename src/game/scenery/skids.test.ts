import { expect, it } from 'vitest'
import { layStates } from '../roadStates'
import { Track } from '../track'
import { createSkids, findSkids } from './skids'
import { ROAD_ATTRIBUTE } from './surfaces'
import { rubberSettings } from './surfaceSettings'

const LENGTH = 3000
const fill = <T>(value: T) => new Array<T>(LENGTH).fill(value)
/** Bends to and fro, 40 m of radius at the tightest, with a stop line. */
function winding(tunnel: boolean): Track {
  let [x, z] = [0, 0]
  const points = Array.from({ length: LENGTH }, (_, i): [number, number, number] => {
    const way = 1.2 * Math.sin(i / 48)
    return [(x += Math.sin(way)), 800, (z -= Math.cos(way))]
  })
  return new Track({
    names: [], points, halfWidths: fill(3.5), banks: fill(0), lanes: fill(2), lanesAhead: fill(1), laneWidths: fill(3), carriageways: fill(6), bays: [], sidewalks: [], gutters: [], roadsides: [],
    delineators: [], signs: [], lamps: [], crossings: [], stopLines: [], marks: [], noOvertaking: [], verges: { left: fill([]), right: fill([]) }, rails: [], walls: [],
    tunnels: tunnel ? [{ from: 0, to: LENGTH - 1, clearance: 4.7 }] : [], bridges: [], mouths: [], openLines: [], under: [], links: [],
  })
}

it('leaves tyre marks on the road, the same each time, faint at both ends', () => {
  const track = winding(false)
  layStates(track, 2)
  const skids = findSkids(track)
  expect(skids.length).toBeGreaterThan(3)
  expect(findSkids(track)).toEqual(skids)
  for (const { from, to, start, end } of skids) {
    expect(to - from).toBeGreaterThanOrEqual(rubberSettings.length[0] - 1)
    for (const offset of [start, end]) expect(Math.abs(offset) + rubberSettings.between / 2 + rubberSettings.width / 2).toBeLessThan(3)
  }
  const geometry = createSkids(track, skids)
  expect(geometry.getAttribute(ROAD_ATTRIBUTE).getX(0)).toBe(0)
  expect(geometry.getAttribute('normal').getY(0)).toBeGreaterThan(0.9)
})

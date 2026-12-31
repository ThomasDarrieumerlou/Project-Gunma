import { readFileSync } from 'node:fs'
import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { surfaceFit } from './quality.mjs'

it('measures the share of a road lying on the ground, bridges aside', async () => {
  const line = Array.from({ length: 100 }, (_, x) => new Vector3(x, 0, 0))
  const road = {
    line,
    rights: line.map(() => new Vector3(0, 0, 1)),
    halfWidths: line.map(() => 3),
    banks: line.map(() => 0),
    isHidden: line.map((_, i) => i < 20),
    isGuessed: line.map(() => false),
  }
  // 20 m of bridge, then 20 m with a wall on the right half.
  const heightAt = async (x, z) => (x < 20 ? -9 : x < 40 && z > 1 ? 2 : 0)
  expect(await surfaceFit(road, heightAt)).toBeCloseTo(0.75)
})

// Written by build:map, which compares every road with the raw lidar.
const maps = JSON.parse(readFileSync('public/maps/index.json', 'utf8'))
describe.each(maps)('$name', ({ id, quality }) => {
  const { roads } = JSON.parse(readFileSync(`public/maps/${id}/track.json`, 'utf8'))
  it('has no road steeper or more tilted than a real street', () => {
    for (const [k, { points, banks, links }] of roads.entries()) {
      const slopes = points.slice(5).map(([x, y, z], i) => Math.abs(y - points[i][1]) / Math.hypot(x - points[i][0], z - points[i][2]))
      expect(Math.max(...slopes), `slope of road ${k}`).toBeLessThan(0.27)
      // At a junction, a road lies across the slope of the other one.
      const isJoining = (i) => links.some(({ at }) => Math.abs(at - i) < 35)
      expect(Math.max(...banks.map((bank, i) => (isJoining(i) ? 0 : Math.abs(bank)))), `bank of road ${k}`).toBeLessThan(0.13)
      expect(Math.max(...banks.map(Math.abs)), `bank of road ${k} at its junctions`).toBeLessThan(0.2)
    }
  })

  it.each(quality.roads)('$label lies on the real ground', ({ fit }) => {
    if (fit === null) return // no fine survey to compare with
    // The lowest is an old street of Ikaho, narrower than what the lidar can tell between two walls.
    expect(fit).toBeGreaterThan(0.84)
  })
})

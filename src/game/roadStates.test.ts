import { describe, expect, it } from 'vitest'
import { layStates, ORDINARY, reliefAt, roadStateAt, roadStates, roadStateSettings, sectionsOf } from './roadStates'
import { reliefSettings } from './scenery/surfaceSettings'
import type { RoadData } from './track'
import { Track } from './track'

const LENGTH = 6000
const fill = <T>(value: T) => new Array<T>(LENGTH).fill(value)
function road(width: number, more: Partial<RoadData> = {}): Track {
  return new Track({
    names: [], points: Array.from({ length: LENGTH }, (_, i) => [0, 800, -i]), halfWidths: fill(width / 2 + 0.5), banks: fill(0), lanes: fill(width > 5 ? 2 : 1), lanesAhead: fill(1),
    laneWidths: fill(3), carriageways: fill(width), bays: [], sidewalks: [], gutters: [], roadsides: [], delineators: [], signs: [], lamps: [], crossings: [], stopLines: [], marks: [],
    noOvertaking: [], verges: { left: fill([]), right: fill([]) }, rails: [], walls: [], tunnels: [], bridges: [], mouths: [], openLines: [], under: [], links: [], ...more,
  })
}
const laid = (track: Track, seed = 3) => (layStates(track, seed), track)
const metresOf = (track: Track, id: string) => sectionsOf(track).filter((s) => s.id === id).reduce((sum, { from, to }) => sum + to - from + 1, 0)

describe('road states', () => {
  it('leaves a road ordinary until they are laid', () => {
    for (const key of ['wear', 'holes', 'grip', 'paint'] as const) expect(roadStateAt(road(6), 50, key)).toBe(ORDINARY[key])
    expect(reliefAt(road(6), 50, 1, 2)).toBe(0)
  })

  it('covers the road with sections, the same ones each time', () => {
    const track = laid(road(4))
    const sections = sectionsOf(track)
    expect(sections[0]!.from).toBe(0)
    expect(sections.at(-1)!.to).toBe(LENGTH - 1)
    sections.slice(1).forEach(({ from, id }, i) => {
      expect(from).toBe(sections[i]!.to + 1)
      expect(id).not.toBe(sections[i]!.id)
    })
    expect(sectionsOf(laid(road(4)))).toEqual(sections)
    expect(new Set(sections.map(({ id }) => id)).size).toBe(Object.keys(roadStates).length)
  })

  it('goes gradually from one state to the next', () => {
    const track = laid(road(4))
    for (const key of Object.keys(ORDINARY) as (keyof typeof ORDINARY)[]) {
      for (let i = 1; i < LENGTH; i++) expect(Math.abs(roadStateAt(track, i, key) - roadStateAt(track, i - 1, key))).toBeLessThan(0.12)
    }
  })

  it('keeps wide roads better, and never turns them into a dirt track', () => {
    const total = (width: number, id: string) => [1, 2, 3, 4].reduce((sum, seed) => sum + metresOf(laid(road(width), seed), id), 0)
    expect(total(7, 'dirt')).toBe(0)
    expect(total(3.5, 'dirt')).toBeGreaterThan(800)
    expect(total(7, 'clean')).toBeGreaterThan(total(3.5, 'clean') * 1.8)
  })

  it('is ordinary at a junction and dry in a tunnel', () => {
    const track = laid(road(4, { links: [{ at: 1000, road: 1, index: 0 }], tunnels: [{ from: 3000, to: 3400, clearance: 4.7 }] }))
    for (const key of ['wear', 'holes', 'bumps', 'dirt', 'grip'] as const) {
      expect(roadStateAt(track, 1000 + roadStateSettings.junction[0], key)).toBeCloseTo(ORDINARY[key], 5)
    }
    expect(roadStateAt(track, 3200, 'dirt')).toBe(0)
  })

  it('has potholes and bumps as deep as they are set, where the road is broken only', () => {
    const track = laid(road(4))
    const bumpy = sectionsOf(track).find(({ id }) => id === 'bumpy')!
    const middle = Math.round((bumpy.from + bumpy.to) / 2)
    const heights = Array.from({ length: 4000 }, (_, k) => reliefAt(track, middle, (k % 50) * 0.3, Math.floor(k / 50) * 0.3))
    const [low, high] = [Math.min(...heights), Math.max(...heights)]
    expect(low).toBeLessThan(-0.03)
    expect(low).toBeGreaterThan(-reliefSettings.depth - reliefSettings.bump / 2 - 0.001)
    expect(high).toBeLessThan(reliefSettings.bump / 2 + 0.001)
  })
})

import { readFileSync } from 'node:fs'
import { Quaternion, Vector3 } from 'three'
import { describe, expect, it, test, vi } from 'vitest'
import type { MapData } from '../track'
import { RoadNetwork } from '../network'
import { placeMirrors } from '../scenery/mirrors'
import { Weather } from '../weather/Weather'
import { Clutter } from './Clutter'
import { placeStorm, placeWorks, type Placed } from './placing'
import { clutterKinds, worksSettings } from './settings'

const DT = 1 / 60
const spotOf = ({ place }: Placed) => new Vector3().setFromMatrixPosition(place)

describe.each(['haruna', 'rokko'])('%s', (id) => {
  const { roads } = JSON.parse(readFileSync(`public/maps/${id}/track.json`, 'utf8')) as MapData
  const { tracks } = new RoadNetwork(roads)
  const { works, things } = placeWorks(tracks)
  const storm = placeStorm(tracks, () => 1)
  const mirrors = placeMirrors(tracks)
  const metres = tracks.reduce((sum, { points }) => sum + points.length, 0)

  it('has few of each', () => {
    const count = Object.groupBy([...things, ...storm], ({ kind }) => kind)
    console.info(id, metres, 'm', works.length, 'works', mirrors.length, 'mirrors', Object.entries(count).map(([kind, all]) => `${kind} ${all!.length}`).join(', '))
    expect(works.length).toBeGreaterThan(0)
    expect(works.length).toBeLessThan(metres / 1500)
    expect(mirrors.length).toBeGreaterThan(5)
    expect(mirrors.length).toBeLessThan(metres / 150)
  })

  it('always leaves a lane free, and works stay away from junctions', () => {
    for (const { track, from, to, side } of works) {
      expect(track.links.every(({ at }) => at < from - 60 || at > to + 60)).toBe(true)
      for (const thing of things.filter((thing) => thing.track === track && thing.kind !== 'notice' && thing.index >= from && thing.index <= to)) {
        const { x, z } = spotOf(thing)
        expect(track.locate(x, z, thing.index).lateral * side).toBeGreaterThan(0)
      }
    }
    for (const rock of storm.filter(({ kind }) => kind === 'rock')) {
      const { x, z } = spotOf(rock)
      const { lateral, left, right } = rock.track.locate(x, z, rock.index)
      expect(Math.max(left + lateral, right - lateral)).toBeGreaterThan(2.7) // half of it is the rock's
    }
  })

  it('keeps mirrors off the roads', () => {
    for (const place of mirrors) {
      const at = new Vector3().setFromMatrixPosition(place)
      for (const track of tracks) {
        const i = track.points.findIndex(([x, , z]) => Math.hypot(x - at.x, z - at.z) < 1.5)
        expect(i).toBe(-1)
      }
    }
  })
})

/** Flat and straight, towards the south. */
const track = { locate: (_x: number, z: number) => ({ index: Math.round(z), height: 0 }) }
const thing = (kind: Placed['kind'], z: number, luck: number | null = null, x = 0): Placed => {
  const placed = { kind, track, index: z, luck, place: undefined } as unknown as Placed
  return Object.assign(placed, { place: new Clutter([]).root.matrix.clone().setPosition(x, 0, z) })
}
const carAt = (z: number, speed: number) => ({
  position: new Vector3(0, 0, z), rotation: new Quaternion(), velocity: new Vector3(0, 0, speed), knock: vi.fn(),
  spec: { dimensions: { width: 1.7, length: 4.2, trackWidth: 1.4, wheelbase: 2.4 } },
})
const drive = (clutter: Clutter, car: ReturnType<typeof carAt>, seconds: number, debris = 0) => {
  for (let t = 0; t < seconds; t += DT) {
    car.position.addScaledVector(car.velocity, DT)
    clutter.update(car as never, debris, DT)
  }
}
const heights = (clutter: Clutter) => clutter['things'].map(({ at }) => at)

test('a cone flies once, lands on the road and comes back at the restart', () => {
  const clutter = new Clutter([thing('cone', 20)])
  const car = carAt(0, 20)
  drive(clutter, car, 1)
  expect(car.knock).toHaveBeenCalledTimes(1)
  car.velocity.set(0, 0, 0)
  drive(clutter, car, 8)
  const [cone] = heights(clutter)
  expect(cone!.z).toBeGreaterThan(25)
  expect(cone!.y).toBeCloseTo(clutterKinds.cone.lying)
  clutter.repair()
  expect(cone!.z).toBe(20)
})

test('a wheel feels a branch, and the car passes over a stone between its wheels', () => {
  const car = carAt(0, 25)
  drive(new Clutter([thing('stone', 20)]), car, 1.5)
  expect(car.knock).not.toHaveBeenCalled()
  car.position.z = 0
  drive(new Clutter([thing('stone', 20, null, 0.7)]), car, 1.5)
  expect(car.knock).toHaveBeenCalledTimes(1)
})

test('what the storm leaves never appears in front of the player', () => {
  const clutter = new Clutter([thing('branch', 50, 0.5), thing('branch', 500, 0.5)])
  const car = carAt(0, 0)
  const shown = () => clutter['things'].map(({ isShown }) => isShown)
  drive(clutter, car, 0.1)
  expect(shown()).toEqual([false, false])
  drive(clutter, car, 0.1, 1)
  expect(shown()).toEqual([false, true])
})

test('mist follows a storm, and the roads get cleared later', () => {
  const weather = new Weather('changing', undefined, () => 0.5, 'summer')
  while (weather.id !== 'storm') weather.skip()
  for (let t = 0; t < 120; t++) weather.update(1)
  expect(weather.debris).toBeGreaterThan(0.9)
  weather.skip()
  expect(weather.id).toBe('afterStorm')
  for (let t = 0; t < 60; t++) weather.update(1)
  expect(weather.debris).toBeGreaterThan(0.9)
  expect(weather.rain).toBeLessThan(0.05)
  weather.skip()
  expect(weather.id).not.toBe('afterStorm')
})

test('the notice comes before the cones', () => expect(worksSettings.notice).toBeGreaterThan(worksSettings.taper))

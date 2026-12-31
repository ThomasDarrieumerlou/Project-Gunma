import { existsSync } from 'node:fs'
import { expect, it } from 'vitest'
import { vehicles } from '../vehicles'
import { carSounds } from './carSounds'
import { mixEngine } from './engineSounds'
import type { CarState } from './sound'

const idle: CarState = { rpm: 900, revs: 0.12, load: 0, speed: 0, rush: 0, gust: 0, braking: 0, sliding: 0, locked: 0, onGrass: false, rain: 0, wet: 0, puddle: 0, cover: 0, ice: 0, gale: 0, thunder: 0, soil: 'grass', impact: 0, railScrape: 0, dirt: 0, jolt: 0, strip: 0, clank: 0, crack: 0, plastic: 0, coating: 0, gutter: 0, tone: 0, isSinging: false, bang: 0, floorScrape: 0 }

it('has a file for every sound', () => {
  const files = [...Object.values(carSounds).map(({ source }) => source), ...vehicles.flatMap(({ sound, exhaust }) => [exhaust.backfire.file, ...sound.recordings.map(({ file }) => file)])]
  for (const file of files) expect(existsSync(`public/${file}`), file).toBe(true)
})

it('plays each sound when it should', () => {
  const heard = (state: Partial<CarState>) => Object.keys(carSounds).filter((id) => carSounds[id]!.volume({ ...idle, ...state }) > 0)
  expect(heard({})).toEqual([])
  expect(heard({ speed: 20 })).toEqual(['road', 'wind'])
  expect(heard({ speed: 20, braking: 1 })).toEqual(['road', 'wind', 'brakes'])
  expect(heard({ speed: 20, sliding: 1 })).toEqual(['road', 'wind', 'slide'])
  expect(heard({ speed: 20, sliding: 1, locked: 1, onGrass: true })).toEqual(['road', 'wind', 'ground'])
  expect(heard({ speed: 50, rush: 1 })).toEqual(['road', 'wind', 'rumble'])
  expect(heard({ rain: 1, wet: 1 })).toEqual(['rain'])
  expect(heard({ rain: 1, wet: 1, speed: 20 })).toEqual(['road', 'wetRoad', 'rain', 'wind'])
  expect([heard({ thunder: 0.9 }), heard({ thunder: 0.4 }), heard({ gale: 1 })]).toEqual([['thunderNear'], ['thunderFar'], ['gale']])
  expect(heard({ cover: 1, speed: 20 })).toEqual(['road', 'snow', 'wind'])
  expect(heard({ strip: 1, speed: 10 })).toEqual(['road', 'wind', 'strip'])
  expect(heard({ impact: 5 })).toEqual(['impact'])
  expect(heard({ railScrape: 1 })).toEqual(['rail'])
  expect(heard({ floorScrape: 1 })).toEqual(['floor'])
})

it.each(vehicles)('$name: blends the recordings of the engine without a hole', ({ sound: { recordings }, physics: { engine: { minRpm, maxRpm } } }) => {
  for (let rpm = minRpm; rpm <= maxRpm; rpm += 100) {
    for (const load of [0, 0.5, 1]) {
      const power = mixEngine(recordings, rpm, load).reduce((sum, volume) => sum + volume ** 2, 0)
      expect(power).toBeCloseTo(1)
    }
  }
  const heard = (load: number) => recordings.filter((_, i) => mixEngine(recordings, maxRpm, load)[i]! > 0).map(({ throttle }) => throttle)
  expect(heard(1)).toEqual(['on'])
  expect(heard(0)).toEqual(['off'])
})

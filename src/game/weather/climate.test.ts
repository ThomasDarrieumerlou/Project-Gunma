import { describe, expect, it } from 'vitest'
import type { Track } from '../track'
import { seaLevelTemperature } from './climate'
import { seasons, type Season } from './seasons'
import { weatherSettings, type WeatherId } from './settings'
import { Weather, type Place } from './Weather'
import { exposureAt, nameOfWind, windSettings } from './wind'

const HARUNA = 36.4
const [LAKE, TOWN] = [1090, 650]
const { kinds } = weatherSettings
const placeAt = (height: number, day: number, hour = 12, clouds = 1): Place => ({ seaLevel: seaLevelTemperature(day, hour, clouds, HARUNA), height, exposure: 1 })
/** A season with one weather only. */
const only = (season: Season, id: WeatherId) => {
  const odds = Object.entries(seasons[season].weather)
  const before = odds.slice(0, odds.findIndex(([other]) => other === id))
  const sum = (list: typeof odds) => list.reduce((total, [, weight]) => total + weight, 0)
  return new Weather('changing', { ...weatherSettings, lasts: [1e9, 1e9] }, () => (sum(before) + 0.5) / sum(odds), season)
}
const rest = (weather: Weather, place: Place, seconds = 900) => {
  for (let t = 0; t < seconds; t++) weather.update(1, place)
  return weather
}

describe('temperature', () => {
  it('is close to the real one at the lake and in the town', () => {
    const mean = (day: number, height: number) => (seaLevelTemperature(day, 8, 0, HARUNA) + seaLevelTemperature(day, 20, 0, HARUNA)) / 2 - 0.0065 * height
    expect(mean(15, LAKE)).toBeCloseTo(-2.7, 0)
    expect(mean(227, LAKE)).toBeCloseTo(20.4, 0)
    expect(mean(15, TOWN) - mean(15, LAKE)).toBeCloseTo(2.9, 1)
  })

  it('is colder before dawn, less so under clouds, and never jumps', () => {
    const swing = (clouds: number) => seaLevelTemperature(20, 14, clouds, HARUNA) - seaLevelTemperature(20, 2, clouds, HARUNA)
    expect(swing(0)).toBeGreaterThan(swing(1) * 2)
    for (let day = 1; day <= 365; day++) {
      const next = seaLevelTemperature((day % 365) + 1, 0, 0, HARUNA)
      expect(Math.abs(next - seaLevelTemperature(day, 24, 0, HARUNA))).toBeLessThan(0.3)
    }
  })
})

describe('height', () => {
  it('turns the snow of the lake into rain on the way to the town', () => {
    const weather = only('winter', 'snow')
    expect(weather.id).toBe('snow')
    const day = 346 // mid-December
    rest(weather, placeAt(LAKE, day, 22))
    expect(weather.name).toBe('Neige')
    expect(weather.cover).toBeGreaterThan(0.95)
    expect(weather.rain).toBeLessThan(0.05)
    let { grip } = weather
    for (let height = LAKE; height > TOWN; height -= 2) {
      weather.update(0.5, placeAt(height, day, 22))
      expect(Math.abs(weather.grip - grip)).toBeLessThan(0.01)
      grip = weather.grip
    }
    expect(weather.name).toBe('Pluie')
    expect(weather.rain).toBeGreaterThan(weather.snow)
    expect(weather.temperature).toBeGreaterThan(1)
  })

  it('freezes the road at the lake only, by night more than by day', () => {
    const iceAt = (height: number, hour: number) => rest(only('winter', 'ice'), placeAt(height, 346, hour, 0.3)).ice
    expect(iceAt(LAKE, 4)).toBeCloseTo(1)
    expect(iceAt(LAKE, 14)).toBeLessThan(0.9)
    expect(iceAt(TOWN, 14)).toBe(0)
  })

  it('thickens the fog', () => {
    const fogAt = (height: number) => rest(new Weather('fog'), placeAt(height, 300)).fog
    expect(fogAt(LAKE)).toBeGreaterThan(1.4 * fogAt(TOWN))
  })

  it('leaves alone the weather that the player picked, and the thermometer agrees', () => {
    for (const id of ['snow', 'rain', 'ice'] as const) {
      for (const [height, day] of [[TOWN, 200], [LAKE, 20]] as const) {
        const { rain, snow, cover, ice, grip, name, temperature } = rest(new Weather(id), placeAt(height, day))
        expect({ rain, snow, cover, ice, name }).toMatchObject({ rain: expect.closeTo(kinds[id].rain), snow: expect.closeTo(kinds[id].snow), cover: expect.closeTo(kinds[id].cover), ice: expect.closeTo(kinds[id].ice), name: kinds[id].name })
        expect(grip).toBeCloseTo(kinds[id].grip)
        if (id === 'rain') expect(temperature).toBeGreaterThanOrEqual(3)
        else expect(temperature).toBeLessThanOrEqual(0)
      }
    }
  })
})

describe('wind', () => {
  const all = <T,>(value: T) => new Array<T>(100).fill(value)
  // To the north: the left is west.
  const road = (left = 0, bridge = false) =>
    ({ bridges: bridge ? [{ from: 0, to: 99 }] : [], directionAt: () => [0, -1], verges: { left: all([left]), right: all([0]) } }) as unknown as Track
  const [toEast, toWest, toNorth] = [{ x: 1, z: 0 }, { x: -1, z: 0 }, { x: 0, z: -1 }]

  it('is stronger on heights and bridges, weaker in the woods and behind a hill', () => {
    const open = exposureAt(road(), 50, TOWN, 0, toEast)
    expect(exposureAt(road(), 50, LAKE, 0, toEast)).toBeGreaterThan(open)
    expect(exposureAt(road(0, true), 50, TOWN, 0, toEast)).toBeGreaterThan(open)
    expect(exposureAt(road(), 50, TOWN, 1, toEast)).toBeLessThan(open)
    expect(exposureAt(road(800), 50, TOWN, 0, toEast)).toBeLessThan(open * 0.6)
    for (const way of [toWest, toNorth]) expect(exposureAt(road(800), 50, TOWN, 0, way)).toBeCloseTo(open) // no hill on that side
    expect(exposureAt(road(0, true), 50, 3000, 0, toEast)).toBeLessThanOrEqual(windSettings.most)
  })

  it('comes from the side of the season, wanders, and turns to the next one without a jump', () => {
    const weather = new Weather('storm', weatherSettings, Math.random, 'winter')
    const before = weather.windWay.clone()
    let [least, most] = [Infinity, -Infinity]
    for (let t = 0; t < 1200; t++) {
      if (t === 600) weather.setSeason('autumn')
      weather.update(1)
      expect(weather.windWay.length()).toBeCloseTo(1)
      expect(weather.windWay.distanceTo(before)).toBeLessThan(0.1)
      before.copy(weather.windWay)
      if (t < 600) [least, most] = [Math.min(least, weather.windFrom), Math.max(most, weather.windFrom)]
      expect(weather.gust.clone().cross(weather.windWay).length()).toBeCloseTo(0)
    }
    const { wind } = seasons.winter
    expect(least).toBeGreaterThanOrEqual(wind - windSettings.wanders)
    expect(most).toBeLessThanOrEqual(wind + windSettings.wanders)
    expect(most - least).toBeGreaterThan(windSettings.wanders)
    expect(Math.cos(((weather.windFrom - seasons.autumn.wind) * Math.PI) / 180)).toBeGreaterThan(0.8)
  })

  it('has a name', () => {
    expect([0, 90, 315, 350, 380, -45].map(nameOfWind)).toEqual(['nord', 'est', 'nord-ouest', 'nord', 'nord', 'nord-ouest'])
  })
})

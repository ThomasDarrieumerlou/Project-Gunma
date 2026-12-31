import { Color } from 'three'
import { expect, it } from 'vitest'
import { weatherSettings, type WeatherId } from './settings'
import { frostAt, iceAt, SHELTERED } from './ice'
import { poolAt, puddleAt } from './puddles'
import { blendSeasons, seasonOf, seasons, type Season } from './seasons'
import { Weather } from './Weather'
import type { Track } from '../track'

const { kinds, lasts } = weatherSettings
const ids = Object.keys(kinds) as WeatherId[]

it.each(ids)('%s: is there from the start, and stays', (id) => {
  const weather = new Weather(id)
  for (let t = 0; t < 1000; t++) weather.update(1)
  const { rain, wet, grip, clouds, snow, cover, ice } = kinds[id]
  expect(weather).toMatchObject({ id, rain, wet, clouds, snow, cover, ice })
  expect(new Weather(id).grip).toBe(grip)
  expect(weather.grip).toBeCloseTo(grip)
})

it.each(Object.keys(seasons) as Season[])('%s: brings its own weather, as often as it should, without a jump', (season) => {
  let seed = 1
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const weather = new Weather('changing', weatherSettings, random, season)
  const spent = new Map<WeatherId, number>()
  let [id, since, grip, wet] = [weather.id, 0, weather.grip, weather.wet]
  for (let t = 0; t < 60_000; t++, since++) {
    weather.update(1)
    spent.set(weather.id, (spent.get(weather.id) ?? 0) + 1)
    expect(Math.abs(weather.grip - grip)).toBeLessThan(0.04)
    expect(Math.abs(weather.wet - wet)).toBeLessThan(0.1)
    ;[grip, wet] = [weather.grip, weather.wet]
    if (weather.id === id) continue
    expect(since).toBeGreaterThanOrEqual(lasts[0] - 1)
    ;[id, since] = [weather.id, 0]
  }
  expect([...spent.keys()].sort()).toEqual(Object.keys(seasons[season].weather).sort())
})

it('leaves the snow behind when spring comes, unless the player picked it', () => {
  const [free, fixed] = [new Weather('changing', weatherSettings, () => 0, 'winter'), new Weather('snow', weatherSettings, () => 0, 'winter')]
  expect([free.id, fixed.id]).toEqual(['lightSnow', 'snow'])
  for (const weather of [free, fixed]) {
    weather.setSeason('spring')
    weather.update(1)
  }
  expect([free.id, fixed.id]).toEqual(['clear', 'snow'])
})

it('knows the season of a date, and blends their colours without a jump', () => {
  expect(['2026-12-01', '2027-02-28', '2027-03-01', '2027-07-14', '2027-10-15'].map((date) => seasonOf(new Date(date)))).toEqual(['winter', 'winter', 'spring', 'summer', 'autumn'])
  const colors = { grass: new Color(), leaves: new Color(), litter: new Color(), field: new Color(), paddy: new Color() }
  const { leaves } = colors
  const before = new Color()
  let fallen = blendSeasons(365, colors)
  before.copy(leaves)
  for (let day = 1; day <= 365; day++) {
    const now = blendSeasons(day, colors)
    expect(Math.abs(now - fallen)).toBeLessThan(0.03)
    fallen = now
    expect(Math.hypot(leaves.r - before.r, leaves.g - before.g, leaves.b - before.b)).toBeLessThan(0.02)
    before.copy(leaves)
  }
})

it('is greasy at the start of the rain only, and dries slower than it gets wet', () => {
  const weather = new Weather('clear')
  while (weather.id !== 'drizzle') weather.skip()
  for (let t = 0; t < 25; t++) weather.update(1)
  expect(weather.grip).toBeLessThan(kinds.drizzle.grip)
  for (let t = 0; t < 300; t++) weather.update(1)
  expect(weather.grip).toBeCloseTo(kinds.drizzle.grip, 2)
  while ((weather.id as WeatherId) !== 'clear') weather.skip()
  for (let t = 0; t < 15; t++) weather.update(1)
  expect(weather.rain).toBeLessThan(0.1)
  expect(weather.wet).toBeGreaterThan(0.3)
})

it('flashes in a storm only, and the thunder comes later', () => {
  const calm = new Weather('downpour')
  const storm = new Weather('storm')
  const heard: number[] = []
  let [strikes, last, since] = [0, storm.strike, 10]
  for (let t = 0; t < 600; t += 1 / 60) {
    calm.update(1 / 60)
    storm.update(1 / 60)
    since += 1 / 60
    expect(calm.flash + calm.thunder).toBe(0)
    expect(storm.gust.length()).toBeLessThanOrEqual(kinds.storm.gusts)
    if (storm.strike !== last) {
      expect(since).toBeGreaterThan(1.9) // never a flicker
      ;[last, since] = [storm.strike, 0]
      strikes++
    }
    if (storm.thunder) heard.push(storm.thunder)
  }
  expect(strikes).toBeGreaterThan(20)
  expect(strikes).toBeLessThan(80)
  expect(Math.abs(heard.length - strikes)).toBeLessThanOrEqual(5)
})

it('keeps water where the road is flat, on its low side, and lets it run down a slope', () => {
  const road = (slope: number, bank: number) =>
    ({
      points: Array.from({ length: 400 }, (_, i) => [0, -slope * i, -i]),
      banks: new Array(400).fill(bank),
      leftPaved: new Array(400).fill(4),
      rightPaved: new Array(400).fill(4),
      isUnder: () => false,
      isInTunnel: () => false,
    }) as unknown as Track
  const [flat, tilted, steep] = [road(0, 0), road(0, 0.04), road(0.07, 0)]
  expect(poolAt(tilted, 200, -4)).toBeGreaterThan(3 * poolAt(tilted, 200, 4))
  const share = (track: Track, spread: number) => {
    let wet = 0
    for (let i = 20; i < 380; i++) for (let x = -4; x <= 4; x++) wet += puddleAt(track, i, x, x, -i, spread)
    return wet / 3240
  }
  expect(share(flat, 0)).toBe(0)
  expect(share(steep, 1)).toBe(0)
  expect(share(flat, 1)).toBeGreaterThan(share(flat, 0.5))
  expect(share(flat, 1)).toBeLessThan(0.5)
  expect(share(flat, 1)).toBeGreaterThan(0.03)
})

it('freezes bridges, shade and hollows first, and never a tunnel', () => {
  // To the west: the south is on the left.
  const road = { left: 0, right: 0, slope: 0.07, isTunnel: false, bridge: false }
  const frost = (change: Partial<typeof road>) => {
    const { left, right, slope, isTunnel, bridge } = { ...road, ...change }
    const all = <T,>(value: T) => new Array<T>(100).fill(value)
    const track = {
      points: Array.from({ length: 100 }, (_, i) => [-i, -slope * i, 0]),
      banks: all(0), leftPaved: all(4), rightPaved: all(4),
      verges: { left: all([left]), right: all([right]) },
      bridges: bridge ? [{ from: 0, to: 99 }] : [],
      directionAt: () => [-1, 0],
      isUnder: () => false,
      isInTunnel: () => isTunnel,
    } as unknown as Track
    return frostAt(track, 50)
  }
  const plain = frost({})
  expect(frost({ left: 600 })).toBeGreaterThan(plain) // a hill to the south
  expect(frost({ right: 600 })).toBe(plain) // to the north, it gives no shade
  expect(frost({ slope: 0 })).toBeGreaterThan(plain)
  expect(frost({ bridge: true })).toBe(1)
  expect(frost({ bridge: true, isTunnel: true })).toBe(SHELTERED)
  const share = (level: number, spread: number) => {
    let sum = 0
    for (let k = 0; k < 4000; k++) sum += iceAt(level, k % 47, k * 1.3, spread)
    return sum / 4000
  }
  expect([share(1, 0), share(SHELTERED, 1)]).toEqual([0, 0])
  expect(share(plain, 1)).toBeLessThan(0.15)
  expect(share(1, 1)).toBeGreaterThan(0.7)
})

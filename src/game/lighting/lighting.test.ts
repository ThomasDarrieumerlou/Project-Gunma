import { BoxGeometry, FogExp2, HemisphereLight, Light, MathUtils, Mesh, MeshStandardMaterial, Scene, ShaderChunk, Vector3 } from 'three'
import { expect, it } from 'vitest'
import { Clock } from './Clock'
import { Lighting, shineAtNight } from './Lighting'
import { lightingSettings } from './settings'
import { sunDirection } from './sun'

const haruna = { lat: 36.48, lon: 138.88 }
const height = (day: number, hour: number) => MathUtils.radToDeg(Math.asin(sunDirection(haruna, day, hour).y))

it('runs the clock over midnight', () => {
  const clock = new Clock(23, 1, '2026-12-31')
  clock.update(90)
  expect(clock.hour).toBeCloseTo(0.5)
  clock.skip(25)
  expect(clock.hour).toBeCloseTo(1.5)
})

it('puts the sun where it really is', () => {
  expect(height(172, 11.75)).toBeCloseTo(90 - 36.48 + 23.44, 0)
  expect(height(355, 11.75)).toBeCloseTo(90 - 36.48 - 23.44, 0)
  // Around the equinox: up in the east at 6, down in the west at 18, due south at noon.
  expect(sunDirection(haruna, 80, 8).x).toBeGreaterThan(0.5)
  expect(sunDirection(haruna, 80, 16).x).toBeLessThan(-0.5)
  expect(sunDirection(haruna, 80, 11.75).z).toBeGreaterThan(0.5)
  expect(Math.abs(height(80, 5.75))).toBeLessThan(2)
})

it('gets dark at night, and lights the lamps then only', () => {
  const scene = new Scene()
  const lamp = shineAtNight(new MeshStandardMaterial({ emissive: 0xffffff, emissiveIntensity: 3 }))
  scene.add(new Mesh(new BoxGeometry(), lamp))
  const levels: number[] = []
  const lighting = new Lighting(scene, haruna, { ...lightingSettings, time: { start: 0, speed: 60, date: '2026-10-15', daysPerNight: 1 } })
  lighting.add({ setNight: (level) => levels.push(level) })
  const ambient = scene.children.find((child) => child instanceof HemisphereLight)!
  expect([lamp.emissiveIntensity, levels.at(-1)]).toEqual([3, 1])
  const midnight = ambient.intensity

  lighting.update(12, new Vector3())
  expect([lamp.emissiveIntensity, levels.at(-1)]).toEqual([0, 0])
  expect(ambient.intensity).toBeGreaterThan(midnight * 5)

  // Never a jump, all day long.
  let before = ambient.intensity
  for (let i = 0; i < 24 * 60; i++) {
    lighting.update(1 / 60, new Vector3())
    expect(Math.abs(ambient.intensity - before)).toBeLessThan(0.05)
    before = ambient.intensity
  }
})

it('draws at another hour without moving the clock', () => {
  const scene = new Scene()
  const lighting = new Lighting(scene, haruna)
  const ambient = scene.children.find((child) => child instanceof HemisphereLight)!
  const night = ambient.intensity
  lighting.drawAt(12, () => {
    expect(scene.fog).toHaveProperty('density', 0) // still there: taking it away builds every shader again
    expect(ambient.intensity).toBeGreaterThan(night)
  })
  expect(scene.fog).toBeInstanceOf(FogExp2)
  expect([ambient.intensity, lighting.clock.hour]).toEqual([night, lightingSettings.time.start])
})

it('gets darker under the clouds at any hour, never brighter, but not on the map', () => {
  const scene = new Scene()
  const lighting = new Lighting(scene, haruna, { ...lightingSettings, time: { start: 0, speed: 0, date: '2026-10-15', daysPerNight: 1 } })
  const lights = () => scene.children.filter((child) => child instanceof Light).map(({ intensity }) => intensity)
  const cover = (clouds: number, fog: number) => {
    lighting.setWeather({ clouds, fog, flash: 0 })
    lighting.update(1, new Vector3())
    return lights()
  }
  for (let hour = 0; hour < 24; hour++, lighting.clock.skip(1)) {
    const clear = cover(0, 0)
    cover(1, 0.006).forEach((level, i) => expect(level).toBeLessThanOrEqual(clear[i]!))
    expect((scene.fog as FogExp2).density).toBe(0.006)
  }
  let noon: number[] = []
  lighting.drawAt(12, () => (noon = lights()))
  lighting.clock.skip(12)
  expect(cover(0, 0)).toEqual(noon)
})

it('skips the lamps that do not reach a pixel, whatever the version of Three.js', () => {
  expect(ShaderChunk.lights_fragment_begin.match(/if \( directLight.visible \) RE_Direct/g)).toHaveLength(2)
})

it('turns the pages of the calendar at midnight', () => {
  const clock = new Clock(22, 1, '2026-12-28', 7)
  expect(clock.day).toBe(362)
  clock.skip(1.5)
  expect(clock.date.toISOString()).toMatch('2026-12-28')
  clock.skip(1)
  expect(clock.date.toISOString()).toMatch('2027-01-04')
  expect(clock.day).toBe(4)
  const end = new Clock(12, 1, '2027-01-31')
  end.skipMonth()
  expect(end.date.toISOString()).toMatch('2027-02-28')
})

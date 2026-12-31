import { expect, it } from 'vitest'
import { screenSettings, ScreenWeather } from './ScreenWeather'

function after(seconds: number, rain: number, snow: number, speed: number, screen = new ScreenWeather()) {
  for (let t = 0; t < seconds; t += 1 / 60) screen.update(rain, snow, speed, 1 / 60)
  return screen
}

it('gets wetter with the rain and with the speed, then dries', () => {
  const [light, heavy, fast] = [after(8, 0.3, 0, 0), after(8, 1, 0, 0), after(8, 1, 0, 40)]
  expect(heavy.water).toBeGreaterThan(light.water * 2)
  expect(fast.water).toBeGreaterThan(heavy.water * 3)
  expect(fast.beat).toBeGreaterThan(heavy.beat * 2)
  expect(fast.water).toBeLessThanOrEqual(screenSettings.rain.most)
  expect(fast.blown).toBe(1)
  expect(after(20, 0, 0, 40, fast).isClear).toBe(true)
})

it('gathers more flakes when it snows hard and when the car goes fast', () => {
  const [light, hard, fast] = [after(8, 0, 0.35, 0), after(8, 0, 1, 0), after(8, 0, 1, 30)]
  expect(hard.flakes).toBeGreaterThan(light.flakes * 2)
  expect(fast.flakes).toBeGreaterThan(hard.flakes * 4)
})

it('lets frost climb slowly under the snow, never under the rain', () => {
  expect(after(30, 1, 0, 20).frost).toBe(0)
  const screen = after(4, 0, 0.6, 20)
  expect(screen.frost).toBeGreaterThan(0.05)
  expect(screen.frost).toBeLessThan(0.4)
  expect(after(60, 0, 0.6, 20, screen).frost).toBe(1)
  expect(after(15, 0, 0, 20, screen).frost).toBe(0)
})

it('wipes faster under a downpour, without a jump, and comes to rest', () => {
  const strokes = (rain: number) => {
    const screen = after(10, rain, 0, 20)
    let [count, last] = [0, screen.swing]
    for (let t = 0; t < 30; t += 1 / 60) {
      screen.update(rain, 0, 20, 1 / 60)
      expect(Math.abs(screen.swing - last)).toBeLessThan(0.08)
      if (last < 0.5 && screen.swing >= 0.5) count++
      last = screen.swing
    }
    return count
  }
  expect(strokes(0)).toBe(0)
  expect(strokes(1)).toBeGreaterThan(strokes(0.2) * 1.8)
  expect(after(12, 0, 0, 20, after(7.3, 1, 0, 20)).swing).toBe(0)
})

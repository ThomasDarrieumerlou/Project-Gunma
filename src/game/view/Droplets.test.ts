import { Vector2, Vector3 } from 'three'
import { expect, it } from 'vitest'
import { Droplets, MARK, type Forces, type Pane } from './Droplets'
import { screenSettings, ScreenWeather } from './ScreenWeather'

const lens: Pane = { size: new Vector3(0.8, -0.5, 0.5), wipers: [], sweep: 1, side: 1, source: new Vector2(0, 0.1) }
const windscreen: Pane = { ...lens, source: null }

/** Mean speed of the drops that run, once it has rained for a while. */
function flow(pane: Pane, speed: number, forces: Forces = { push: 0, side: 0 }) {
  let seed = 1
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const [weather, droplets] = [new ScreenWeather(), new Droplets(random)]
  const sum = { x: 0, y: 0, out: 0, landed: 0 }
  let seen = 0
  for (let t = 0; t < 12; t += 1 / 60) {
    weather.update(1, 0, speed, 1 / 60)
    droplets.update(weather, pane, forces, 1 / 60)
    if (t < 6) continue
    for (const { x, y, speedX, speedY } of droplets.running) {
      sum.x += speedX
      sum.y += speedY
      sum.out += (speedX * x + speedY * (y - 0.1)) / Math.hypot(x, y - 0.1)
      seen++
    }
    sum.landed += droplets.count
  }
  expect(droplets.count * MARK).toBeLessThanOrEqual(droplets.marks.length)
  expect(droplets.running.length).toBeLessThanOrEqual(screenSettings.drops.streams)
  return { x: sum.x / seen, y: sum.y / seen, out: sum.out / seen, landed: sum.landed }
}

it('runs down when still, up a windscreen and off a lens at speed, faster and faster', () => {
  expect(flow(windscreen, 0).y).toBeLessThan(-0.03)
  const [slow, fast] = [flow(windscreen, 18), flow(windscreen, 35)]
  expect(slow.y).toBeGreaterThan(0.1)
  expect(fast.y).toBeGreaterThan(slow.y * 2)
  expect(fast.landed).toBeGreaterThan(flow(windscreen, 0).landed * 2.5)
  expect(flow(lens, 35).out).toBeGreaterThan(0.4)
})

it('drifts to the outside of a bend, and holds back under the brakes', () => {
  const straight = flow(windscreen, 20)
  expect(flow(windscreen, 20, { push: 0, side: 0.8 }).x).toBeLessThan(straight.x - 0.15)
  expect(flow(windscreen, 20, { push: -0.8, side: 0 }).y).toBeLessThan(straight.y - 0.15)
})

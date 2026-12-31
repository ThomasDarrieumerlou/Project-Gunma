import { MathUtils, type Vector2, type Vector3 } from 'three'
import { screenSettings, type ScreenWeather } from './ScreenWeather'

const { clamp, lerp, damp } = MathUtils
const MOST_NEW = 64 // drops that land in one frame
/** Numbers of a mark: from x, y, to x, y, radius, metres run so far, 1 for a drop that runs. */
export const MARK = 7

/** The glass, as in `Glass`, and where the air comes from on a lens. A windscreen has none: the air climbs it. */
export interface Pane {
  size: Vector3
  wipers: Vector3[]
  sweep: number
  side: number
  source: Vector2 | null
}

/** Forces on the car, in g: forwards, and to its right. */
export interface Forces {
  push: number
  side: number
}

interface Drop {
  x: number
  y: number
  speedX: number
  speedY: number
  radius: number
  run: number
  age: number
  seed: number
}

/**
 * Moves the drops that run over the glass: gravity, the air of the speed, and the bends and brakes of the car drive them.
 * Only numbers: `WaterMap` draws the marks they leave.
 */
export class Droplets {
  readonly running: Drop[] = []
  readonly marks = new Float32Array((screenSettings.drops.streams + MOST_NEW) * MARK)
  count = 0
  private landing = 0
  private lastSwing = 0

  constructor(private readonly random = Math.random, private readonly settings = screenSettings.drops) {}

  update(weather: ScreenWeather, pane: Pane, forces: Forces, delta: number): void {
    const { settings, running, random } = this
    const share = weather.water / screenSettings.rain.most
    this.count = 0

    const wanted = settings.streams * share
    // A few at a time, or they would all start together.
    for (let left = Math.ceil(wanted * delta * 5); left > 0 && running.length < wanted; left--) {
      const place = this.place(pane)
      if (place) running.push({ ...place, speedX: 0, speedY: 0, radius: lerp(...settings.streamSize, random()), run: 0, age: 0, seed: random() * 100 })
    }
    for (let i = running.length - 1; i >= 0; i--) {
      const drop = running[i]!
      const [x, y] = [drop.x, drop.y]
      this.move(drop, weather, pane, forces, delta)
      if (drop.radius < settings.streamSize[0] * 0.5 || !this.isOn(pane, drop) || this.isWiped(pane, drop, weather.swing)) running.splice(i, 1)
      else this.mark(x, y, drop.x, drop.y, drop.radius, drop.run, 1)
    }

    this.landing = Math.min(MOST_NEW, this.landing + settings.splashes * share * delta)
    for (; this.landing >= 1; this.landing--) {
      const place = this.place(pane)
      if (!place) continue
      const radius = lerp(...settings.splashSize, random() ** 4)
      const [flowX, flowY] = this.flow(place.x, place.y, weather, pane, forces)
      // The air stretches them as they hit.
      const length = Math.min(2.5, Math.hypot(flowX, flowY) * settings.stretch) * radius
      const long = length / (Math.hypot(flowX, flowY) || 1)
      this.mark(place.x - flowX * long, place.y - flowY * long, place.x, place.y, radius, random() * 100, 0)
    }
    this.lastSwing = weather.swing
  }

  /** Speed of an average drop at a spot, in heights of the picture (or metres on a windscreen) per second. */
  private flow(x: number, y: number, { speed, blown }: ScreenWeather, { source }: Pane, { push, side }: Forces): [number, number] {
    const { falls, blows, sways } = this.settings
    const air = blows * Math.min(1.5, speed / screenSettings.rain.fast) ** 1.5
    let [awayX, awayY] = [x * 0.5, 1] // up the glass, a little to the sides
    if (source) [awayX, awayY] = [x - source.x, y - source.y]
    const long = Math.hypot(awayX, awayY) || 1
    // What the car does, the water does the other way: to the outside of a bend, and down a windscreen that brakes.
    return [(awayX / long) * air - side * sways, (awayY / long) * air - falls * (1 - blown) + (source ? 0 : push * sways)]
  }

  private move(drop: Drop, weather: ScreenWeather, pane: Pane, forces: Forces, delta: number): void {
    const { settings } = this
    drop.age += delta
    const [flowX, flowY] = this.flow(drop.x, drop.y, weather, pane, forces)
    const { age, seed } = drop
    // Slow, it holds to the glass, then runs all at once. The air leaves it no rest.
    const starts = Math.max(0, Math.sin(age * 1.7 + seed) + 0.6 * Math.sin(age * 4.3 + 2 * seed)) * 1.6
    const pace = lerp(starts, 0.8 + 0.4 * Math.sin(age * 9 + seed), weather.blown) * (drop.radius / settings.streamSize[1]) * 1.4
    const turn = settings.wanders * lerp(1, 0.45, weather.blown) * (Math.sin(drop.run * 31 + seed) + 0.6 * Math.sin(drop.run * 73 + 3 * seed))
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
    drop.speedX = damp(drop.speedX, (flowX * cos - flowY * sin) * pace, 9, delta)
    drop.speedY = damp(drop.speedY, (flowX * sin + flowY * cos) * pace, 9, delta)
    const [stepX, stepY] = [drop.speedX * delta, drop.speedY * delta]
    drop.x += stepX
    drop.y += stepY
    const step = Math.hypot(stepX, stepY)
    drop.run += step
    // It leaves water behind, and gathers the drops on its way.
    drop.radius = Math.min(settings.streamSize[1] * 1.3, drop.radius + step * settings.gathers * (weather.water - 0.35 - 0.3 * Math.sin(seed)))
  }

  /** Somewhere on the glass, seldom in the middle of a lens, where the road is. */
  private place({ size, source }: Pane): { x: number; y: number } | null {
    const [x, y] = [(2 * this.random() - 1) * size.x, lerp(size.y, size.z, this.random())]
    if (source && this.random() > lerp(this.settings.middle, 1, clamp((Math.hypot(x, y) - 0.1) / 0.4, 0, 1))) return null
    return { x, y }
  }

  private isOn({ size }: Pane, { x, y, radius }: Drop): boolean {
    return Math.abs(x) < size.x + radius && y > size.y - radius && y < size.z + radius
  }

  private isWiped({ wipers, sweep, side }: Pane, { x, y }: Drop, swing: number): boolean {
    if (swing === this.lastSwing) return false
    return wipers.some((wiper) => {
      const [acrossX, upY] = [x * side - wiper.x, y - wiper.y]
      const turn = Math.atan2(upY, acrossX) / sweep
      return Math.hypot(acrossX, upY) < wiper.z && turn >= Math.min(swing, this.lastSwing) && turn <= Math.max(swing, this.lastSwing)
    })
  }

  private mark(...numbers: number[]): void {
    this.marks.set(numbers, this.count++ * MARK)
  }
}

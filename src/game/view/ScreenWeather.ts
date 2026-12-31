import { MathUtils } from 'three'

const { clamp, damp, lerp, smoothstep } = MathUtils

/** What rain and snow leave on the glass, in front of the eyes. Seconds, m/s, and shares from 0 to 1. */
export const screenSettings = {
  rain: {
    /** Most of the places for a drop that are taken, under the heaviest rain. */
    most: 0.85,
    /** Share of the rain that reaches the glass of a car standing still. All of it at `fast`. */
    still: 0.22,
    fast: 33,
    /** To get wet, then to dry. */
    wets: 0.8,
    dries: 2.5,
    /** Speeds between which the air takes over from gravity: drops run up or outwards instead of down. */
    blown: [8, 22],
    /** Lengths of their track that wet flakes run per second: down when still, blown at `fast`. */
    runs: [0.12, 0.9],
  },
  /** Rain on the glass, in heights of the picture, or metres on a windscreen, and seconds. */
  drops: {
    /** Drops that run at once, and that land per second, under the heaviest rain at full speed. */
    streams: 130,
    splashes: 480,
    streamSize: [0.0055, 0.0125] as [number, number],
    splashSize: [0.0022, 0.012] as [number, number],
    /** Speed of a drop that runs: down when still, pushed by the air at `rain.fast`, and under 1 g of a bend or of the brakes. */
    falls: 0.16,
    blows: 1.3,
    sways: 0.7,
    /** Radians a drop strays from its way. */
    wanders: 0.4,
    /** How much bigger or smaller it gets as it runs, how long the air makes those that land. */
    gathers: 0.012,
    stretch: 1.4,
    /** Share of the drops that land in the middle of the lens, where the road is. */
    middle: 0.3,
    /** For the trails and the drops to dry: when still, and at speed. */
    dries: [4, 1.3],
  },
  snow: { most: 0.7, still: 0.15, fast: 30, wets: 1.2, dries: 2.5 },
  /** How much more often flakes hit the glass at `fast` than standing still. */
  hits: 3,
  /** Blur of the thinnest drops, that cannot be told apart, under the heaviest rain: on the sides of the lens, then on a windscreen. */
  film: [1.3, 1],
  frost: {
    /** Highest it climbs, as a share of the height of the glass, and how thick it is: on the lens, and on a windscreen. */
    lens: { height: 0.07, shows: 0.4 },
    windscreen: { height: 0.15, shows: 0.8 },
    /** To grow while it snows, and to melt. */
    grows: 20,
    melts: 12,
  },
  wipers: {
    /** Seconds of one stroke and back, then from one start to the next: under a few drops, under a downpour. */
    stroke: 1.1,
    every: [4.5, 1.2],
    /** Amount on the glass that starts them. */
    from: 0.03,
    /** Seconds for the drops to come back after a stroke. */
    refill: 1.6,
  },
}

type Falling = Pick<typeof screenSettings.snow, 'most' | 'still' | 'fast' | 'wets' | 'dries'>

/** Follows what lies on the glass. Only numbers: `ScreenPass` draws them, and the wipers of the cockpit follow. */
export class ScreenWeather {
  /** Share of the places taken by drops, and by flakes. */
  water = 0
  flakes = 0
  /** 0 to 1. */
  frost = 0
  /** How far the drops have run, and how much the air rather than gravity drives them, 0 to 1. */
  run = 0
  /** Of the car. */
  speed = 0
  blown = 0
  /** Grows with each flake that may hit: faster at speed. */
  beat = 0
  /** Of the wipers: 0 to 1 from one start to the next, and the share of it they move. */
  cycle = 1
  active = 1

  constructor(private readonly settings = screenSettings) {}

  get isClear(): boolean {
    return this.water < 0.004 && this.flakes < 0.004 && this.frost < 0.01
  }

  /** Seconds from one stroke to the next. */
  get period(): number {
    return this.settings.wipers.stroke / this.active
  }

  /** Where the wipers are: 0 at rest, 1 at the end of their way. */
  get swing(): number {
    return this.cycle < this.active ? (1 - Math.cos((2 * Math.PI * this.cycle) / this.active)) / 2 : 0
  }

  /** `rain` and `snow` that fall on the car, 0 to 1. */
  update(rain: number, snow: number, speed: number, delta: number): void {
    const { settings } = this
    this.speed = speed
    const settle = (value: number, falling: number, { most, still, fast, wets, dries }: Falling) => {
      const target = falling * most * lerp(still, 1, clamp(speed / fast, 0, 1))
      return damp(value, target, 1 / (target > value ? wets : dries), delta)
    }
    this.water = settle(this.water, rain, settings.rain)
    this.flakes = settle(this.flakes, snow, settings.snow)
    const { grows, melts } = settings.frost
    this.frost = snow > 0.02 ? Math.min(1, this.frost + (delta / grows) * (0.4 + 0.6 * snow)) : Math.max(0, this.frost - delta / melts)

    const { blown, runs, fast } = settings.rain
    this.blown = smoothstep(speed, blown[0]!, blown[1]!)
    this.run = (this.run + delta * lerp(runs[0]!, runs[1]!, clamp(speed / fast, 0, 1))) % 1000
    this.beat = (this.beat + delta * lerp(1, settings.hits, clamp(speed / fast, 0, 1))) % 1000
    this.wipe(delta)
  }

  private wipe(delta: number): void {
    const { stroke, every, from } = this.settings.wipers
    const amount = Math.max(this.water / this.settings.rain.most, this.flakes / this.settings.snow.most)
    const isWanted = Math.max(this.water, this.flakes) > from
    // A stroke that has begun goes to its end.
    if (!isWanted && this.cycle >= this.active) return
    this.cycle += delta / this.period
    if (this.cycle < 1) return
    this.cycle %= 1
    // Only between two strokes: a new pace in the middle of one would make them jump.
    this.active = stroke / lerp(every[0]!, every[1]!, clamp(amount * 1.4, 0, 1))
  }
}

import type { Car, Contact, Controls } from '../car'
import { carSounds } from './carSounds'
import { backfireSound, engineSounds } from './engineSounds'
import { EngineVoice, type HeardEngine } from './EngineVoice'
import type { Weather } from '../weather/Weather'
import { createSound, type CarState, type Sound } from './sound'

const FULL_SCRAPE = 12 // m/s along a rail or on the road
const REACTION = { load: 9, sliding: 10, touch: 40, release: 7 } // per second: neither an engine nor a tyre changes its voice at once

/** What is left of the engine and the road at the end of the rush, when the wind covers them: Hz, and volume. */
const MUFFLED = { hertz: 1_500, volume: 0.45 }
const ALL_HERTZ = 20_000

type WeatherHeard = Pick<Weather, 'rain' | 'wet' | 'cover' | 'gale' | 'thunder'>

/** Lets the car be heard. Follows it once per frame, and changes nothing in the simulation. */
export class CarAudio {
  private readonly context = new AudioContext({ sampleRate: 44_100 }) // that of the files: a loop resampled would click
  private readonly master = new GainNode(this.context)
  private readonly muffler = new BiquadFilterNode(this.context, { type: 'lowpass', frequency: ALL_HERTZ, Q: 0.5 })
  private readonly muffled = new GainNode(this.context)
  private readonly sounds: Sound[]
  private readonly listeners = new AbortController()
  private paused = false
  private load = 0
  private sliding = 0
  private locked = 0
  private railScrape = 0
  private floorScrape = 0
  private time = 0
  private tone = 0

  /** Engines of the other players. */
  private readonly others: EngineVoice[]

  constructor(private readonly car: Car, others = 0) {
    const limiter = new DynamicsCompressorNode(this.context, { threshold: -10, ratio: 12, attack: 0.003, release: 0.2 })
    this.master.connect(limiter).connect(this.context.destination)
    this.muffler.connect(this.muffled).connect(this.master)
    const { sound, exhaust } = car.spec
    this.sounds = [...engineSounds(sound), backfireSound(exhaust), ...Object.values(carSounds)].map((spec) =>
      createSound(this.context, spec.kind === 'loop' && spec.isMuffled ? this.muffler : this.master, spec),
    )

    this.others = Array.from({ length: others }, () => new EngineVoice(this.context, this.muffler, car.spec))

    const { signal } = this.listeners
    // Out of sight, the game stops but a loop would go on. And the browser may wait for a key before any sound.
    document.addEventListener('visibilitychange', () => this.refresh(), { signal })
    window.addEventListener('keydown', () => this.refresh(), { signal })
  }

  /** 0 to 1. */
  setVolume(volume: number): void {
    this.master.gain.setTargetAtTime(volume ** 2, this.context.currentTime, 0.02) // squared: closer to what the ear feels
  }

  setPaused(paused: boolean): void {
    this.paused = paused
    this.refresh()
  }

  /** `rush` is how much the speed is felt, 0 to 1, and `bang` how loud the exhaust fires, 0 most of the time. */
  update(controls: Controls, weather: WeatherHeard, contact: Contact, rush: number, bang: number, dt: number): void {
    const state = this.listen(controls, weather, contact, rush, bang, dt)
    const now = this.context.currentTime
    this.muffler.frequency.setTargetAtTime(ALL_HERTZ * (MUFFLED.hertz / ALL_HERTZ) ** rush, now, 0.1) // the ear counts in octaves
    this.muffled.gain.setTargetAtTime(1 + (MUFFLED.volume - 1) * rush, now, 0.1)
    for (const sound of this.sounds) sound.update(state)
  }

  /** One for each of the other players there is room for. */
  hear(engines: readonly HeardEngine[]): void {
    engines.forEach((engine, i) => this.others[i]?.update(engine))
  }

  beep(hertz: number, seconds: number): void {
    const { context } = this
    const end = context.currentTime + seconds
    const gain = new GainNode(context, { gain: 0.18 })
    gain.gain.setTargetAtTime(0, end - 0.04, 0.012) // cut at once, it would click
    const tone = new OscillatorNode(context, { type: 'triangle', frequency: hertz })
    tone.connect(gain).connect(this.master)
    tone.start()
    tone.stop(end + 0.05)
  }

  dispose(): void {
    this.listeners.abort()
    void this.context.close()
  }

  private refresh(): void {
    const wanted = !this.paused && !document.hidden
    if (wanted === (this.context.state === 'running')) return
    void (wanted ? this.context.resume() : this.context.suspend())
  }

  private listen(controls: Controls, { rain, wet, cover, gale, thunder }: WeatherHeard, { impact, scrape, floor, jolt, strip, clank, crack, plastic }: Contact, rush: number, bang: number, dt: number): CarState {
    const { car } = this
    this.time += dt
    const wave = (hertz: number) => Math.sin(2 * Math.PI * hertz * this.time)
    const { speed, forwardSpeed, rpm } = car
    const isCovered = car.road.track.isInTunnel(car.road.index)
    // Pressed while going backwards, the brake pedal is the accelerator.
    const isReversing = controls.brake > 0 && forwardSpeed < 0.5
    const throttle = isReversing ? controls.brake * 0.6 : controls.throttle
    const { slide, isLocked } = car.readTyres()
    const follow = (value: number, target: number, rate: number) => value + (target - value) * (1 - Math.exp(-rate * dt))
    this.sliding = follow(this.sliding, slide, REACTION.sliding)
    this.locked = follow(this.locked, isLocked ? Math.min(1, speed / 8) : 0, REACTION.sliding)
    // The car bounces along a rail: metal answers at once, then fades over the gaps.
    const rub = (value: number, target: number) => follow(value, target, target > value ? REACTION.touch : REACTION.release)
    this.railScrape = rub(this.railScrape, Math.min(1, scrape / FULL_SCRAPE))
    this.floorScrape = rub(this.floorScrape, Math.min(1, floor / FULL_SCRAPE))
    this.tone = car.tone || this.tone // a note keeps its pitch while it fades
    this.load = follow(this.load, car.isShifting ? 0 : throttle, REACTION.load)
    return {
      rpm,
      revs: rpm / car.spec.physics.engine.maxRpm,
      load: this.load,
      speed,
      rush,
      gust: 0.5 + 0.25 * wave(0.37) + 0.15 * wave(0.9) + 0.1 * wave(5.3), // slow swells, and some flutter
      braking: isReversing ? 0 : controls.brake,
      sliding: this.sliding,
      locked: this.locked,
      onGrass: car.road.onGrass,
      rain: isCovered ? 0 : rain,
      wet: isCovered ? 0 : wet,
      puddle: car.puddle * Math.min(1, speed / 15),
      cover: isCovered ? 0 : cover,
      ice: car.ice,
      gale: isCovered ? 0 : gale,
      thunder,
      dirt: car.dirt,
      jolt,
      strip,
      clank,
      crack,
      plastic,
      coating: car.coating,
      gutter: car.gutter,
      tone: this.tone,
      isSinging: car.tone > 0,
      bang,
      soil: car.road.soil,
      impact,
      railScrape: this.railScrape,
      floorScrape: this.floorScrape,
    }
  }
}

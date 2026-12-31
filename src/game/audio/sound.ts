import type { Soil } from '../roadsides'

/** What the car is doing, as far as the ear is concerned. */
export interface CarState {
  rpm: number
  /** Share of the redline, 0 to 1. */
  revs: number
  /** How hard the engine pulls, 0 to 1. */
  load: number
  /** m/s. */
  speed: number
  /** How much the speed itself is felt, 0 to 1. The same as for the eyes. */
  rush: number
  /** Strength of the wind of the moment, 0 to 1. */
  gust: number
  /** Brakes slowing the car, 0 to 1. */
  braking: number
  /** Tyres sliding sideways, 0 to 1. */
  sliding: number
  /** Wheels locked by the handbrake, 0 to 1. */
  locked: number
  onGrass: boolean
  /** Rain falling on the car, 0 to 1. */
  rain: number
  /** Water on the road, 0 to 1. */
  wet: number
  /** How much of the car is in a puddle, 0 to 1. */
  puddle: number
  /** Snow on the ground, and black ice under the car, 0 to 1. */
  cover: number
  ice: number
  /** Wind of a storm, 0 to 1. */
  gale: number
  /** Loudness of a thunder that starts now, 0 to 1. */
  thunder: number
  /** Earth on the road, 0 to 1, and how fast a pothole moves a wheel, m/s. */
  dirt: number
  jolt: number
  /** How hard a wheel rolls over something across the lane, 0 to 1, and over something of steel. */
  strip: number
  clank: number
  /** Something of wood or stone, and of plastic, knocked away now, 0 to 1. */
  crack: number
  plastic: number
  /** Rough red asphalt, and a gutter, under the wheels, 0 to 1. */
  coating: number
  gutter: number
  /** Hz of the last grooves of the road that sings, and whether the car is on them. */
  tone: number
  isSinging: boolean
  /** Loudness of a bang of the exhaust that starts now, 0 to 1. */
  bang: number
  /** What covers the ground beside the road. */
  soil: Soil
  /** Speed at which the car has just hit a rail, m/s. 0 most of the time. */
  impact: number
  /** Bodywork rubbing along a rail, 0 to 1. */
  railScrape: number
  /** Floor of the car rubbing on the road, 0 to 1. */
  floorScrape: number
}

type Follow = (state: CarState) => number

/** A sound that never stops: only its volume, pitch and tone follow the car. */
export interface LoopSpec {
  kind: 'loop'
  /** Address of the audio file. */
  source: string
  volume: Follow
  /** 1 is the speed at which it was recorded. */
  pitch?: Follow
  /** Frequencies above this many Hz are muffled. */
  lowPass?: Follow
  /** Fades behind the wind at very high speed. */
  isMuffled?: boolean
}

/** A sound played once each time `volume` rises above 0. */
export interface HitSpec {
  kind: 'hit'
  /** Address of the audio file. */
  source: string
  volume: Follow
  /** Seconds before it can be heard again. */
  rest: number
  /** 1 by default. Lower and muffled, a clang becomes a thud. */
  pitch?: number
  /** Hz. */
  lowPass?: number
}

export type SoundSpec = LoopSpec | HitSpec

const REACTION = 0.03 // seconds: smooth enough not to click

/** One playing sound. */
export abstract class Sound {
  protected buffer: AudioBuffer | null = null

  constructor(
    protected readonly context: AudioContext,
    protected readonly output: AudioNode,
  ) {}

  abstract update(state: CarState): void
  protected onLoad(): void {}

  async load(source: string): Promise<void> {
    const { context } = this
    try {
      const response = await fetch(source)
      if (!response.ok) throw new Error(`${source}: ${response.status}`)
      this.buffer = await context.decodeAudioData(await response.arrayBuffer())
    } catch (error) {
      if (context.state !== 'closed') console.error('Sound not loaded', error) // the game goes on without it
      return
    }
    if (context.state !== 'closed') this.onLoad()
  }
}

export class LoopSound extends Sound {
  private readonly gain: GainNode
  private readonly filter: BiquadFilterNode
  private player: AudioBufferSourceNode | null = null

  constructor(context: AudioContext, output: AudioNode, private readonly spec: LoopSpec) {
    super(context, output)
    this.gain = new GainNode(context, { gain: 0 })
    this.filter = new BiquadFilterNode(context, { type: 'lowpass', frequency: 20_000 })
    this.filter.connect(this.gain).connect(output)
  }

  update(state: CarState): void {
    const now = this.context.currentTime
    const { volume, pitch, lowPass } = this.spec
    this.gain.gain.setTargetAtTime(volume(state), now, REACTION)
    if (pitch) this.player?.playbackRate.setTargetAtTime(pitch(state), now, REACTION)
    if (lowPass) this.filter.frequency.setTargetAtTime(lowPass(state), now, REACTION)
  }

  protected override onLoad(): void {
    this.player = new AudioBufferSourceNode(this.context, { buffer: this.buffer, loop: true })
    this.player.connect(this.filter)
    this.player.start()
  }
}

export class HitSound extends Sound {
  private readyAt = 0

  constructor(context: AudioContext, output: AudioNode, private readonly spec: HitSpec) {
    super(context, output)
  }

  update(state: CarState): void {
    const { context, spec } = this
    const volume = spec.volume(state)
    if (volume <= 0 || !this.buffer || context.currentTime < this.readyAt) return
    this.readyAt = context.currentTime + spec.rest
    const player = new AudioBufferSourceNode(context, { buffer: this.buffer, playbackRate: (spec.pitch ?? 1) * (0.9 + 0.2 * Math.random()) })
    const filter = new BiquadFilterNode(context, { type: 'lowpass', frequency: spec.lowPass ?? 20_000 })
    player.connect(filter).connect(new GainNode(context, { gain: volume })).connect(this.output)
    player.start()
  }
}

export function createSound(context: AudioContext, output: AudioNode, spec: SoundSpec): Sound {
  const sound = spec.kind === 'loop' ? new LoopSound(context, output, spec) : new HitSound(context, output, spec)
  void sound.load(spec.source)
  return sound
}

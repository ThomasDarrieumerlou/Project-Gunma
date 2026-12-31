import type { VehicleSpec } from '../vehicles/spec'
import { engineSounds } from './engineSounds'
import { createSound, type EngineState, type Sound } from './sound'

/** The engine of another car, as heard from here. */
export interface HeardEngine {
  rpm: number
  /** 0 to 1. */
  load: number
  /** 0 to 1. */
  volume: number
  /** -1 on the left, 1 on the right. */
  pan: number
}

const REACTION = 0.05 // seconds

/** The same recordings as the car of the player, somewhere around them. */
export class EngineVoice {
  private readonly gain: GainNode
  private readonly side: StereoPannerNode
  private readonly sounds: Sound<EngineState>[]
  private readonly maxRpm: number

  constructor(private readonly context: AudioContext, output: AudioNode, spec: VehicleSpec) {
    this.gain = new GainNode(context, { gain: 0 })
    this.side = new StereoPannerNode(context)
    this.gain.connect(this.side).connect(output)
    this.maxRpm = spec.physics.engine.maxRpm
    this.sounds = engineSounds(spec.sound).map((sound) => createSound(context, this.gain, sound))
  }

  update({ rpm, load, volume, pan }: HeardEngine): void {
    const now = this.context.currentTime
    this.gain.gain.setTargetAtTime(volume, now, REACTION)
    this.side.pan.setTargetAtTime(pan, now, REACTION)
    if (volume) for (const sound of this.sounds) sound.update({ rpm, load, revs: rpm / this.maxRpm })
  }
}

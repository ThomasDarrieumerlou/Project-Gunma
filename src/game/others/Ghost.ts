import { MathUtils, type Vector3 } from 'three'
import type { Controls } from '../car'
import type { Race } from '../race'
import { stockSetup } from '../vehicles/setup'
import type { VehicleSpec } from '../vehicles/spec'
import { OtherCar, OtherCarShape } from './OtherCar'
import { POSE_SIZE, readPose } from './pose'
import { POSE_RATE, Recorder, type Recording } from './Recording'

export const ghostSettings = {
  paint: 0xdfeeff,
  opacity: 0.55,
  /** Metres to the car or to the camera: it is invisible at the first, and whole from the second. */
  fade: [3.5, 12],
} as const

export interface GhostReading {
  x: number
  z: number
  /** Seconds the player is behind it. Negative when ahead. */
  gap: number
}

/** The best run of the player on a stage, that drives along with them, and the recording of the next one. */
export class Ghost {
  readonly car: OtherCar
  isEnabled = true
  private readonly pose = new Float32Array(POSE_SIZE)
  private readonly recorder = new Recorder()
  /** Steps since the clock started. The ghost goes on after the player has finished. */
  private steps = 0
  private isOver = false
  /** The run that just ended, to race against from the next start. */
  private next: Recording | null = null

  constructor(
    vehicle: VehicleSpec,
    /** Seconds of a step of the game. */
    private readonly dt: number,
    private best: Recording | null,
    private readonly onBest: (run: Recording) => void,
  ) {
    this.car = new OtherCar(new OtherCarShape(vehicle))
    this.car.dress({ ...stockSetup, paint: ghostSettings.paint })
    this.car.setOpacity(0)
  }

  restart(): void {
    this.best = this.next ?? this.best
    this.next = null
    this.steps = 0
    this.isOver = false
    this.recorder.finish(0) // what was given up
  }

  /** After each step of the race. */
  step({ phase, car, progress, time }: Pick<Race, 'phase' | 'car' | 'progress' | 'time'>, controls: Controls): void {
    if (phase !== 'racing' && phase !== 'finished') return
    const isPose = this.steps++ % Math.round(1 / POSE_RATE / this.dt) === 0
    if (this.isOver) return
    this.isOver = phase === 'finished'
    if (isPose || this.isOver) this.recorder.add(readPose(car, controls, progress))
    if (!this.isOver) return
    const run = this.recorder.finish(time)
    if (!run || (this.best && time >= this.best.time)) return
    this.next = run
    this.onBest(run)
  }

  update(player: Vector3, eye: Vector3, delta: number): void {
    if (!this.isEnabled || !this.best || !this.steps) return this.car.setOpacity(0)
    this.car.show(this.best.at(this.seconds, this.pose), delta)
    const { position } = this.car.root
    const near = Math.min(position.distanceTo(player), position.distanceTo(eye))
    this.car.setOpacity(ghostSettings.opacity * MathUtils.smoothstep(near, ...ghostSettings.fade))
  }

  read({ phase, progress, time }: Pick<Race, 'phase' | 'progress' | 'time'>): GhostReading | null {
    if (!this.isEnabled || !this.best || !this.steps) return null
    const gap = phase === 'finished' ? time - this.best.time : this.seconds - this.best.whenAt(progress)
    return { x: this.pose[0]!, z: this.pose[2]!, gap }
  }

  /** Since the first pose. */
  private get seconds(): number {
    return (this.steps - 1) * this.dt
  }
}

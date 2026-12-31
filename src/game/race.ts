import type { Car, Controls } from './car'
import type { RoadNetwork } from './network'
import type { Place, Stage, Track } from './track'

/** `race`: against the clock on one road. `free`: anywhere, without a clock. */
export type GameMode = 'race' | 'free'
export type RacePhase = 'ready' | 'racing' | 'finished' | 'free'

const START_MARGIN = 20
const RUNOFF = 80
const OFF_COURSE = 15 // metres beyond the edge: against the clock, no short cut through the forest
const BEHIND = 14 // metres from another car
const FALLEN = 30 // metres under the road
const STOPPED: Controls = { throttle: 0, brake: 0, steer: 0, handbrake: true }

/** Rules of the game. In a race, the clock starts with the car and stops at the finish line. */
export class Race {
  /** Along the road. The start is further than the finish when the road is driven backwards. */
  readonly startDistance: number
  readonly finishDistance: number
  private readonly isReversed: boolean
  phase: RacePhase = 'ready'
  time = 0
  /** Metres driven since the start. */
  driven = 0

  constructor(
    private readonly network: RoadNetwork,
    /** The road of the stage, in this network. */
    private readonly track: Track,
    { from, to }: Pick<Stage, 'from' | 'to'>,
    private readonly mode: GameMode,
    readonly car: Car,
    /** Metres beyond the usual start: not on top of the others. */
    private ahead = 0,
    /** Somebody else gives the start, with `go`. */
    private readonly isShared = false,
  ) {
    this.isReversed = from > to
    const way = this.isReversed ? -1 : 1
    this.startDistance = track.distanceAt(from) + way * START_MARGIN
    this.finishDistance = track.distanceAt(to) - way * RUNOFF
    this.restart()
  }

  get progress(): number {
    return Math.min(1, Math.max(0, (this.car.road.distance - this.startDistance) / (this.finishDistance - this.startDistance)))
  }

  /** `renews`: with new tyres and brakes. */
  restart(renews = true): void {
    this.phase = this.mode === 'free' ? 'free' : 'ready'
    this.time = 0
    this.driven = 0
    if (renews) this.car.strain.renew()
    this.car.placeAt(this.track, this.startDistance + (this.isReversed ? -1 : 1) * this.ahead, this.isReversed)
  }

  /** Back to the start, this many metres beyond the line. */
  lineUp(ahead: number, renews: boolean): void {
    this.ahead = ahead
    this.restart(renews)
  }

  go(): void {
    if (this.phase === 'ready') this.phase = 'racing'
  }

  giveUp(): void {
    if (this.phase === 'racing') this.phase = 'finished'
  }

  /** Puts the car back on the centre line where it is, with the clock still running. */
  recover(): void {
    const { road, heading } = this.car
    if (this.phase === 'racing') this.car.placeAt(road.track, road.distance, this.isReversed)
    if (this.phase !== 'free') return
    const isReversed = -Math.sin(heading) * road.dirX - Math.cos(heading) * road.dirZ < 0
    this.car.placeAt(road.track, road.distance, isReversed)
  }

  /** Sends the car to a point of a road. Never against the clock. */
  teleport({ road, index }: Pick<Place, 'road' | 'index'>): void {
    const track = this.network.tracks[road]
    if (this.phase !== 'free' || !track) return
    this.car.placeAt(track, track.distanceAt(index))
  }

  /** Right behind another car, on the same road and the same way. Never against the clock. */
  joinBehind({ x, z, heading }: { x: number; z: number; heading: number }): void {
    if (this.phase !== 'free') return
    const { track, distance, dirX, dirZ } = this.network.nearest(x, z)
    const isReversed = -Math.sin(heading) * dirX - Math.cos(heading) * dirZ < 0
    this.car.placeAt(track, Math.max(0, distance + (isReversed ? BEHIND : -BEHIND)), isReversed)
  }

  /** The car can leave the road, but not get lost. */
  private keepInReach(): void {
    const { road, position } = this.car
    const beyond = Math.abs(road.lateral) - Math.max(road.left, road.right)
    if (position.y < road.height - FALLEN && beyond < OFF_COURSE) this.recover()
    if (beyond < OFF_COURSE && road.past < OFF_COURSE) return
    if (this.phase === 'free') this.car.relocate()
    else this.recover()
    if (position.y < this.car.road.height - 10 * FALLEN) this.recover() // off the edge of the map
  }

  step(dt: number, controls: Controls): void {
    if (this.phase === 'ready') {
      if (this.isShared || controls.throttle === 0) return
      this.phase = 'racing'
    }
    this.car.step(dt, this.phase === 'finished' ? STOPPED : controls)
    this.driven += this.car.speed * dt
    this.keepInReach()
    if (this.phase !== 'racing') return
    this.time += dt
    if (this.progress === 1) this.phase = 'finished'
  }
}

import { blendPoses, POSE_SIZE, PROGRESS, type Pose } from './pose'

/** Poses per second. */
export const POSE_RATE = 20
const VERSION = 1 // to raise when a pose changes: older recordings are then ignored
const HEAD = 2 // version and time, before the poses
const LONGEST = 1800 * POSE_RATE // half an hour: nobody races against that

/** A whole run, as poses at regular intervals. */
export class Recording {
  constructor(
    /** Seconds at the finish. */
    readonly time: number,
    private readonly poses: Pose[],
  ) {}

  /** Null when it is not a recording that can be read. */
  static read(bytes: ArrayBuffer): Recording | null {
    if (bytes.byteLength % 4) return null
    const numbers = new Float32Array(bytes)
    const count = (numbers.length - HEAD) / POSE_SIZE
    if (numbers[0] !== VERSION || !(numbers[1]! > 0) || !Number.isInteger(count) || count < 2 || !numbers.every(Number.isFinite)) return null
    return new Recording(numbers[1]!, Array.from({ length: count }, (_, i) => numbers.subarray(HEAD + i * POSE_SIZE, HEAD + (i + 1) * POSE_SIZE)))
  }

  write(): Float32Array<ArrayBuffer> {
    const numbers = new Float32Array(HEAD + this.poses.length * POSE_SIZE)
    numbers.set([VERSION, this.time])
    this.poses.forEach((pose, i) => numbers.set(pose, HEAD + i * POSE_SIZE))
    return numbers
  }

  /** Seconds after the first pose. Stays at the last one. */
  at(seconds: number, out: Pose): Pose {
    const last = this.poses.length - 1
    const place = Math.min(last, Math.max(0, seconds * POSE_RATE))
    const i = Math.min(last - 1, Math.floor(place))
    return blendPoses(this.poses[i]!, this.poses[i + 1]!, place - i, out)
  }

  /** Seconds after the first pose when it first got that far, 0 to 1. */
  whenAt(progress: number): number {
    const i = this.poses.findIndex((pose) => pose[PROGRESS]! >= progress)
    if (i <= 0) return i < 0 ? (this.poses.length - 1) / POSE_RATE : 0
    const [before, after] = [this.poses[i - 1]![PROGRESS]!, this.poses[i]![PROGRESS]!]
    return (i - 1 + (progress - before) / (after - before)) / POSE_RATE
  }
}

/** Takes a run down, one pose at a time. */
export class Recorder {
  private poses: Pose[] = []

  add(pose: Pose): void {
    if (this.poses.length <= LONGEST) this.poses.push(pose)
  }

  /** Null for a run too long, or too short, to be worth one. */
  finish(time: number): Recording | null {
    const { poses } = this
    this.poses = []
    return poses.length > LONGEST || poses.length < 2 ? null : new Recording(time, poses)
  }
}

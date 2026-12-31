import { Quaternion, Vector3 } from 'three'
import type { Car, Controls } from '../car'

/**
 * All that is needed to draw a car driven somewhere else, by a ghost or by another player, as plain numbers:
 * place (3), rotation (4), speed, angle of the front wheels, brake, progress on the stage, height of each wheel (4).
 */
export type Pose = Float32Array
export const POSE_SIZE = 15
export const [TURN, SPEED, STEER, BRAKE, PROGRESS, WHEEL] = [3, 7, 8, 9, 10, 11]
const JUMP = 6 // metres between two poses: the car was put back on the road, it did not drive there

const axle = new Vector3()
const [from, to] = [new Quaternion(), new Quaternion()]

export function readPose({ position, rotation, forwardSpeed, wheels }: Pick<Car, 'position' | 'rotation' | 'forwardSpeed' | 'wheels'>, { brake }: Pick<Controls, 'brake'>, progress: number): Pose {
  axle.set(1, 0, 0).applyQuaternion(wheels[0]!.rotation) // however far the wheel has rolled
  return Float32Array.of(...position, ...rotation, forwardSpeed, Math.atan2(-axle.z, axle.x), brake, progress, ...wheels.map((wheel) => wheel.position.y))
}

/** Writes in `out` what is between two poses, at `share` of the way. */
export function blendPoses(a: Pose, b: Pose, share: number, out: Pose): Pose {
  if (Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!) > JUMP) {
    out.set(a)
    return out
  }
  for (let i = 0; i < POSE_SIZE; i++) out[i] = a[i]! + (b[i]! - a[i]!) * share
  from.fromArray(a, TURN).slerp(to.fromArray(b, TURN), share).toArray(out, TURN)
  return out
}

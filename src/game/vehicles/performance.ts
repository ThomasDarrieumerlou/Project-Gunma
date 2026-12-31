// What a car can do, worked out without driving it: for the gauges of the garage. Checked against the physics engine by its test.
import { WHEELS } from '../physics/chassis'
import type { Curve, VehicleSpec } from './spec'
import type { TyreSpec } from './setup'

const GRAVITY = 9.81
const STEP = 0.02 // seconds
const KMH_100 = 100 / 3.6
const LONGEST = 120 // seconds: by then, it goes as fast as it can
const REV = (2 * Math.PI) / 60

export interface Performance {
  /** km/h. */
  topSpeed: number
  /** Seconds from 0 to 100 km/h. */
  sprint: number
  /** Metres from 100 km/h to 0. */
  braking: number
  /** Sideways, in g: on a dry road, then on a wet one. */
  dryGrip: number
  wetGrip: number
}

/** `wetRoad`: grip the rain leaves on the road. */
export function performanceOf({ dimensions, physics, handling }: VehicleSpec, tyres: TyreSpec, wetRoad: number): Performance {
  const { mass, drag, engine, gearbox, brakes } = physics
  const radius = dimensions.wheelRadius
  const { ratios, finalDrive, shiftUpRpm, shiftTime, clutchReleaseTime } = gearbox

  /** The engine turns with the wheels: it weighs on the car as this many kg more. */
  const engineWeight = (gear: number) => engine.inertia * ((ratios[gear]! * finalDrive) / radius) ** 2
  let [speed, time, gear, pause, sprint, gearAt100] = [0, 0, 0, 0, Infinity, 0]
  for (; time < LONGEST; time += STEP) {
    const ratio = ratios[gear]! * finalDrive
    const spin = Math.max(engine.minRpm * REV, (speed / radius) * ratio)
    const revs = spin / REV
    if (revs > shiftUpRpm && gear < ratios.length - 1) {
      gear++
      pause = shiftTime + clutchReleaseTime / 2 // the clutch bites little by little
    }
    pause -= STEP
    const torque = pause > 0 || revs >= engine.maxRpm ? 0 : engine.maxTorque * at(engine.torque, revs / engine.maxRpm) - engine.damping * engine.inertia * spin
    speed += ((torque * ratio) / radius / (mass + engineWeight(gear)) - drag * speed) * STEP
    if (sprint === Infinity && speed >= KMH_100) [sprint, gearAt100] = [time, gear]
  }
  const brakingForce = WHEELS.reduce((sum, { end }) => sum + (end < 0 ? brakes.front : brakes.rear), 0) / radius
  const cornering = handling.cornering / GRAVITY
  return {
    topSpeed: speed * 3.6,
    sprint,
    braking: KMH_100 ** 2 / (2 * ((brakingForce * tyres.dry) / (mass + engineWeight(gearAt100)))),
    dryGrip: cornering * tyres.dry,
    wetGrip: cornering * tyres.wet * wetRoad,
  }
}

function at(curve: Curve, x: number): number {
  const next = curve.findIndex(([end]) => end >= x)
  if (next <= 0) return curve.at(next)![1]
  const [[x0, y0], [x1, y1]] = [curve[next - 1]!, curve[next]!]
  return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0)
}

import type { VehicleSpec } from './spec'

/**
 * The Sazanami GT (« ripples », as on the lake), an original coupé in the spirit of the Japanese ones of the 1980s.
 * Its size is the average of six real ones: Toyota GR86 and GR Yaris, VW Golf GTI, Honda Civic Type R, Hyundai i30 N,
 * Renault Mégane RS. The wheels are a common size for them (225/40 R18).
 */
export const coupe: VehicleSpec = {
  id: 'coupe',
  name: 'Sazanami GT',
  dimensions: {
    length: 4.31,
    width: 1.82,
    height: 1.42,
    wheelbase: 2.64,
    trackWidth: 1.57,
    wheelRadius: 0.319,
    tyreWidth: 0.225,
    groundClearance: 0.13,
  },
  handling: {
    turnRadius: 6,
    cornering: 13,
    driftCornering: 17,
    steerResponse: 9,
    grip: 9,
    driftGrip: 2.2,
    driftBraking: 16,
    tyreLimit: 24,
    traction: 1,
    aquaplaning: { from: 20, full: 42, loss: 0.45, drag: 0.08 },
    blackIce: 0.6,
    deadLeaves: [0.05, 0.14],
    driftKeepSpeed: 0.75,
    reverseSpeed: 8,
  },
  // The defaults of Jolt Physics 5, or of its vehicle sample when it has none (marked "sample"). Ours are marked "chosen".
  physics: {
    mass: 1500, // sample
    centreOfMass: 0.45, // chosen
    drag: 0.02, // chosen. 0.05 by default
    engine: {
      maxTorque: 550, // chosen. 500 by default
      minRpm: 1000,
      maxRpm: 6000,
      torque: [[0, 0.8], [0.66, 1], [1, 0.8]],
      inertia: 0.5,
      damping: 0.1, // chosen. 0.2 by default
    },
    gearbox: {
      ratios: [2.66, 1.78, 1.3, 1, 0.74],
      reverse: 2.9,
      finalDrive: 3.42,
      shiftUpRpm: 5700, // chosen. 4000 by default: the next gear started without strength
      shiftDownRpm: 3000, // chosen. 2000 by default
      shiftTime: 0.15, // chosen. 0.5 by default: at each gear, the car seemed to brake
      shiftLatency: 0.5,
      clutchReleaseTime: 0.3,
      clutchStrength: 10,
    },
    drive: { frontShare: 0.4, limitedSlip: 1.4 }, // frontShare: chosen
    brakes: { front: 2600, rear: 1500, handbrake: 900 }, // chosen: 15 m/s² in all, 4 with the handbrake
    suspension: {
      lift: 0,
      camber: 0,
      minLength: 0.3,
      maxLength: 0.5,
      frequency: 1.8, // chosen. 1.5 by default
      damping: 0.7, // chosen. 0.5 by default: it went on swaying after a bend
      rollCentre: 0.28, // chosen
      maxLean: 50, // chosen
      antiRollFront: 1000, // stiffer, a wheel no longer climbs a kerb
      antiRollRear: 1000,
    },
    tyres: {
      lengthwise: [[0, 0], [0.06, 9], [0.2, 9]], // chosen: never locks nor spins. By default, 1.2 then 1
      sideways: [[0, 0], [3, 1.2], [20, 1]],
    },
  },
  look: {
    paint: 0x0f8f86,
    body: [[0, 0.48], [0.3, 0.65], [0.975, 0.7], [1, 0.58]],
    cabin: [[0.29, 0.645], [0.475, 0.97], [0.74, 0.97], [0.94, 0.69]],
    rearWing: true,
    eyes: { along: 0.53, up: 0.8, across: 0.4 }, // on the right, as in Japan
  },
  strain: {
    tyres: { heating: 0.12, cooling: 0.05, wear: 0.0015, cornering: 0.3, hotFrom: 0.5, hotLoss: 0.06, wornLoss: 0.08 },
    brakes: { heating: 0.009, cooling: 0.07, wear: 0.00005, hotFrom: 0.6, hotLoss: 0.12, wornLoss: 0.08 },
  },
  exhaust: {
    across: 0.52,
    up: 0.2,
    radius: 0.045,
    backfire: { from: 0.62, most: 4, onShift: 0.55, file: '/sounds/backfire.wav' },
  },
  damage: {
    withstands: 3,
    spread: 0.8,
    zones: {
      front: { until: 0.3, softness: 0.04, limit: 0.5 },
      rear: { from: 0.8, softness: 0.035, limit: 0.4 },
      sides: { softness: 0.014, limit: 0.16 },
      roof: { from: 0.7, softness: 0.012, limit: 0.14 },
    },
    parts: {
      frontBumper: { loosens: 0.08, falls: 0.2, mass: 8 },
      rearBumper: { loosens: 0.08, falls: 0.2, mass: 8 },
      hood: { loosens: 0.18, falls: 0.42, mass: 15 },
      wing: { loosens: 0.08, falls: 0.18, mass: 5 },
    },
    lamps: { breaks: 0.06 },
  },
  sound: {
    recordings: [
      { file: '/sounds/engine-idle.wav', rpm: 806, throttle: 'idle' },
      { file: '/sounds/engine-on-1.wav', rpm: 3575, throttle: 'on' },
      { file: '/sounds/engine-on-2.wav', rpm: 4944, throttle: 'on' },
      { file: '/sounds/engine-on-3.wav', rpm: 5839, throttle: 'on' },
      { file: '/sounds/engine-off-1.wav', rpm: 3392, throttle: 'off' },
      { file: '/sounds/engine-off-2.wav', rpm: 3943, throttle: 'off' },
    ],
  },
}

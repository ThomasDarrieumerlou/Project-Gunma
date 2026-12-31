/**
 * Everything that makes one vehicle different from another. Metres, seconds and radians.
 * To give vehicles something new, add it here: TypeScript then lists every vehicle to complete.
 */
export interface VehicleSpec {
  id: string
  name: string
  dimensions: Dimensions
  handling: Handling
  physics: VehiclePhysics
  look: Look
  strain: StrainSpec
  exhaust: Exhaust
  damage: VehicleDamage
  sound: EngineSound
}

/** What hot or worn parts lose, before the setting of the player multiplies it. */
export interface Losses {
  /** Heat from which they start to lose, 0 to 1. */
  hotFrom: number
  /** Share lost at the hottest, and once worn out. */
  hotLoss: number
  wornLoss: number
}

/** How the tyres and the brakes heat and wear. Heat and wear go from 0 to 1. */
export interface StrainSpec {
  /** Heat per second in a full slide, share of the heat lost per second, wear per second in a full slide. */
  tyres: Losses & {
    heating: number
    cooling: number
    wear: number
    /** What a bend at the limit costs, as a share of a full slide. */
    cornering: number
  }
  /** Heat and wear per metre at full braking, share of the heat lost per second. The front discs glow from 0.2. */
  brakes: Losses & { heating: number; cooling: number; wear: number }
}

/** Two tailpipes, one on each side, and what they spit. */
export interface Exhaust {
  /** Metres: from the middle of the car, above the ground, and across a pipe. */
  across: number
  up: number
  radius: number
  backfire: {
    /** Share of the redline from which lifting the foot burns fuel in the exhaust. */
    from: number
    /** Bangs each time the foot lifts, at most. */
    most: number
    /** Chances of one at a gear change, foot down, 0 to 1. */
    onShift: number
    file: string
  }
}

/** How the bodywork takes a crash. Only the look: the car drives the same. */
export interface VehicleDamage {
  /** m/s lost in one go, below which nothing shows. */
  withstands: number
  /** Metres around the contact that bend with it. */
  spread: number
  /** Crumple zones: soft at both ends, stiff around the people. `until` and `from`: along the car, or up for the roof, 0 to 1. */
  zones: {
    front: Zone & { until: number }
    rear: Zone & { from: number }
    sides: Zone
    roof: Zone & { from: number }
  }
  parts: Record<PartName, PartStrength>
  /** Front and rear. `breaks`: metres of crush from which a lamp gives no more light. */
  lamps: { breaks: number }
}

export interface Zone {
  /** Metres of crush per m/s lost. */
  softness: number
  /** Metres it can be crushed, at most. */
  limit: number
}

/** What can come off. */
export type PartName = 'frontBumper' | 'rearBumper' | 'hood' | 'wing'

export interface PartStrength {
  /** Metres of crush from which it hangs by one side, then from which it falls. */
  loosens: number
  falls: number
  /** kg. */
  mass: number
}

/** Real sizes. The 3D model, the collisions and the camera all follow them. */
export interface Dimensions {
  length: number
  /** Without the mirrors. */
  width: number
  height: number
  wheelbase: number
  /** Between the centres of the left and right tyres. */
  trackWidth: number
  wheelRadius: number
  tyreWidth: number
  groundClearance: number
}

/** Points of a line, by growing x. Straight between them. */
export type Curve = [x: number, y: number][]

/**
 * How it turns and drifts, arcade style. These rules replace the sideways grip of the tyres while the wheels are on the
 * ground. The rest comes from the physics engine: speed, weight, springs, shocks and jumps.
 */
export interface Handling {
  /** Metres, at low speed. */
  turnRadius: number
  /** Sideways acceleration the car holds in a bend, then in a drift. m/s². */
  cornering: number
  driftCornering: number
  /** How fast the car follows the steering, per second. */
  steerResponse: number
  /** How fast a slide stops, per second. */
  grip: number
  driftGrip: number
  /** m/s from which braking into a bend starts a drift. */
  driftBraking: number
  /** Hardest the tyres can push sideways. Past it they slide, instead of catching all at once and throwing the car over. m/s². */
  tyreLimit: number
    /** Most the tyres pull on a wet road, as a share of the weight on them and before the loss of grip. Lower: the wheels spin sooner. */
    traction: number
    /**
     * In a puddle, the tyres float: from this speed, and fully at that one, in m/s. Then `loss` is the share of the grip that goes, and `drag`
     * the share of the speed that the water takes per second.
     */
    aquaplaning: { from: number; full: number; loss: number; drag: number }
    /** Share of the grip that goes on black ice. */
    blackIce: number
    /** The same on a thick bed of dead leaves: dry, then wet. Keep it low, or the car slides without a reason. */
    deadLeaves: [dry: number, wet: number]
  /** Share of the speed lost sideways that a slide gives back forwards, 0 to 1. */
  driftKeepSpeed: number
  /** m/s. */
  reverseSpeed: number
}

/** What the physics engine knows of the car. Torques are in Nm, lengths in metres. */
export interface VehiclePhysics {
  /** kg. */
  mass: number
  /** Height above the ground. The lower, the less the car leans and rolls over. */
  centreOfMass: number
  /** Share of the speed the air takes per second. */
  drag: number
  engine: {
    maxTorque: number
    minRpm: number
    maxRpm: number
    /** Share of the torque available, from 0 to 1, along the revs, from 0 to 1. */
    torque: Curve
    /** kg m². The higher, the slower the revs climb and fall. */
    inertia: number
    damping: number
  }
  /** Automatic. */
  gearbox: {
    /** From the first gear. The higher, the stronger and the slower. */
    ratios: number[]
    reverse: number
    /** Multiplies every ratio. */
    finalDrive: number
    shiftUpRpm: number
    shiftDownRpm: number
    /** Seconds without traction while it shifts, then before it can shift again. */
    shiftTime: number
    shiftLatency: number
    clutchReleaseTime: number
    clutchStrength: number
  }
  drive: {
    /** Share of the torque sent to the front wheels: 0 for rear-wheel drive, 1 for front-wheel drive. */
    frontShare: number
    /** How much faster than the other a wheel may turn. Close to 1, both push together, which helps to drift. */
    limitedSlip: number
  }
  /** Per wheel. The handbrake only slows down: the drift it starts is in `Handling`. */
  brakes: { front: number; rear: number; handbrake: number }
  suspension: {
    /** Metres added between the body and the wheels: below 0, the car sits lower. */
    lift: number
    /** Degrees the top of the wheels leans inwards. Only the look, see `Handling` for the grip. */
    camber: number
    minLength: number
    maxLength: number
    /** Bounces per second. The higher, the stiffer. */
    frequency: number
    /** 0 bounces for ever, 1 does not bounce. */
    damping: number
    /** Height above the ground where a bend pushes the body. At `centreOfMass` it stays flat; at 0 it leans, up to rolling over. */
    rollCentre: number
    /** Degrees it can lean or pitch, at most: below 60, it always falls back on its wheels. */
    maxLean: number
    /** Nm per metre between the springs of both sides. The higher, the flatter the car stays in a bend. */
    antiRollFront: number
    antiRollRear: number
  }
  tyres: {
    /** Grip by slip: 0 rolls, 1 is locked. */
    lengthwise: Curve
    /** Grip by angle between where the wheel points and where it goes, in degrees. Only nearly stopped, see `Handling`. */
    sideways: Curve
  }
}

/** What the engine sounds like. It changes nothing in the driving. */
export interface EngineSound {
  /** Loops of a real engine. At least one of each kind. */
  recordings: EngineRecording[]
}

export interface EngineRecording {
  file: string
  /** Revs at which it was recorded. */
  rpm: number
  /** Foot down, foot up, or standing still. */
  throttle: 'on' | 'off' | 'idle'
}

/** Points of a side view: 0 (front) to 1 (rear) along the length, 0 (ground) to 1 (roof) up the height. */
export type SideView = [along: number, up: number][]

export interface Look {
  paint: number
  /** Top of the body, from the front bumper to the rear one. */
  body: SideView
  /** Windscreen base, front of the roof, rear of the roof, rear window base. */
  cabin: [SideView[number], SideView[number], SideView[number], SideView[number]]
  rearWing: boolean
  /** Of the driver: 0 to 1 along and up the car, then from -1, its left side, to 1. The dashboard follows them. */
  eyes: { along: number; up: number; across: number }
}

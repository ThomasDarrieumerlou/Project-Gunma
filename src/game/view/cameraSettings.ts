/** Where the player looks from, in the order of the key that changes it. */
export const viewIds = ['chase', 'hood', 'cockpit'] as const
export type ViewId = (typeof viewIds)[number]

/** How the cameras behave: behind the car first, then what they share. Metres, degrees, m/s, and shares from 0 to 1. */
export const cameraSettings = {
  /** Speed that gives the full effect below: 130 km/h. */
  fast: 36,
  /** Behind the rear bumper, above the roof, and vertical field of view: standing still, then fast. */
  gap: [3.4, 3.2],
  height: [0.8, 0.65],
  fov: [60, 72],

  /** On the car itself. `fov`: as above. `pitch`: degrees it looks down. `clear`: metres around it without rain nor snow, then all of it. */
  onboard: {
    /** From the foot of the windscreen: metres above, and ahead. */
    hood: { above: 0.26, ahead: 0.1, fov: [60, 74], pitch: 3, clear: [0.6, 2] },
    /** From the eyes of the driver, which are in the vehicle file. */
    cockpit: { fov: [58, 66], pitch: 4, clear: [1.8, 3.2] },
    /** How fast the view follows the slope and the lean of the car, per second. Lower: fewer bumps are felt. */
    steady: 4,
    /** Of the driver, under 1 g: metres the head is thrown back and aside, degrees it looks into the bend. */
    head: { surge: 0.03, bend: 0.03, look: 3 },
  },

  /** Beyond `fast`, the eyes see less and less on the sides. Full at 200 km/h: degrees lost, and darkness of the edges. */
  tunnel: { full: 55, fov: 5, shade: 0.45 },

  /** Speeds between which the view starts to shake, its sides to blur and the lights to trail, more and more: 70 to 200 km/h. */
  rush: [20, 55],
  /** `length` of the streaks, as a share of the way to where the road vanishes. `clear` is the half width of the sharp middle, as a share of the view. */
  blur: { length: 0.22, clear: 0.17 },

  /** Share by which the sides are pulled outwards, as through a wide lens, at the end of `rush`. */
  lens: 0.09,
  /** The same for the car, whose rear is pulled towards the eye. */
  carLens: 0.08,

  /** Behind the rear lights that are on, growing with `rush`: metres at most, and strength when braking, then at night. */
  trail: {
    length: 2,
    braking: 0.4,
    driving: 0.25,
    /** Seconds its end comes after the car in a bend. */
    lag: 0.25,
    /** 0 is a still, even glow; 1 is all in moving threads. */
    life: 0.8,
  },
  /** Half width of the headlight beam, in degrees, before `rush` and at its end. It reaches as far. */
  beam: [35.5, 20],

  /** Turned by the player. */
  look: {
    /** Degrees for a pixel of the mouse, and per second with the stick pushed all the way. */
    mouse: 0.25,
    stick: 170,
    /** While driving faster than `from` m/s, seconds it stays there once released, then how fast it comes back, per second. */
    stays: 1.2,
    back: 3.5,
    from: 2,
    /** Degrees, at most: to each side, up and down. From behind the car, it goes all the way round, and `up` is how high it rises. */
    limits: {
      chase: { side: Infinity, up: 55, down: 12 },
      hood: { side: 100, up: 30, down: 25 },
      cockpit: { side: 80, up: 30, down: 30 },
    },
    /** From behind the car: metres it stays above the ground. */
    above: 0.35,
  },

  /** How fast the camera turns behind the car, per second. */
  follow: 5,
  /** In a slide, share of the way from where the car points to where it really goes. */
  drift: 0.25,

  /** Under 1 g forwards, and the opposite when braking: metres the camera is left behind, degrees the nose rises. */
  surge: { gap: 0.4, pitch: 0.4 },
  /** Braking hard for long, beyond `from` g: metres the camera creeps closer, on top of `surge`, and seconds it takes. */
  hardBraking: { from: 0.5, gap: 0.8, settle: 2.2 },
  /** Under 1 g sideways: the view leans into the bend, and looks into it, in metres beside the car. */
  bend: { roll: 1.6, aim: 0.4 },
  /** Seconds the camera takes to settle after a change. Longer is softer: a gear change must not be seen. */
  settle: 1.8,

  shake: {
    /** Degrees, at the end of `rush`, on the grass, on the worst road, and in the worst hit. */
    speed: 0.22,
    grass: 0.12,
    road: 0.08,
    /** On each bar painted across the lane. */
    strip: 0.14,
    impact: 1,
    /** m/s lost at once that shake the most. */
    worst: 12,
    /** Seconds to calm down after a hit. */
    calm: 0.5,
  },
}

export type CameraSettings = typeof cameraSettings

import type JoltModule from 'jolt-physics'
import type { Vector3 } from 'three'
import type { Curve, SideView, VehicleSpec } from '../vehicles/spec'
import type { Jolt } from './jolt'
import { CAR, MOVING, WHEEL, type World } from './World'

const GRAVITY = 9.81
export const MAX_STEER = Math.PI / 4
/** Width of the cabin, as a share of the body. */
export const CABIN = 0.8
const REACH = 0.05 // rounding of the wheel edges against the ground, as in the Jolt sample

export interface Chassis {
  body: JoltModule.Body
  constraint: JoltModule.VehicleConstraint
  controller: JoltModule.WheeledVehicleController
  /** Sideways grip of the tyres. Off while the car follows `Handling`. */
  setSideways: (isOn: boolean) => void
  /** Most a tyre pulls or brakes, as a share of the weight on it. Infinity leaves it to `tyres.lengthwise`. */
  setTraction: (most: number) => void
  /** Takes the car out of the physics engine. */
  dispose: () => void
}

/** Wheels are in this order everywhere. */
export const WHEELS = [
  { end: -1, side: -1 },
  { end: -1, side: 1 },
  { end: 1, side: -1 },
  { end: 1, side: 1 },
] as const // front left, front right, rear left, rear right

/** Turns a vehicle file into a car of the physics engine. Its origin is on the ground, in the middle; it faces -z. */
export function createChassis({ jolt, system, bodies }: Pick<World, 'jolt' | 'system' | 'bodies'>, { dimensions, physics, look }: VehicleSpec, position: Vector3): Chassis {
  const { width, height, length, groundClearance, wheelbase, trackWidth, wheelRadius, tyreWidth } = dimensions
  const { engine, gearbox, drive, brakes, suspension, tyres } = physics

  const box = new jolt.BoxShapeSettings(new jolt.Vec3(width / 2, (height - groundClearance) / 2, length / 2), 0.05)
  const inertia = box.Create().Get().GetMassProperties()
  inertia.Translate(new jolt.Vec3(0, physics.centreOfMass - (height + groundClearance) / 2, 0))
  inertia.ScaleToMass(physics.mass)
  // What it hits is its silhouette: with a box, the air above the hood would touch first on a slope.
  const outline = new jolt.StaticCompoundShapeSettings()
  // Raised at both ends, as under real bumpers: the wheels reach a kerb before the body does.
  const [low, raised] = [groundClearance / height, (groundClearance + wheelRadius / 2) / height]
  const overhang = 0.5 - (wheelbase / 2 + wheelRadius) / length
  const base: SideView = [[0, raised], [overhang, low], [1 - overhang, low], [1, raised]]
  const none = new jolt.Vec3(0, 0, 0)
  for (const [view, across] of [[[...base, ...look.body], width], [look.cabin, width * CABIN]] as const) {
    const hull = new jolt.ConvexHullShapeSettings()
    for (const [along, up] of view) {
      for (const side of [-1, 1]) hull.mPoints.push_back(new jolt.Vec3((side * across) / 2, up * height, (along - 0.5) * length))
    }
    outline.AddShape(none, jolt.Quat.prototype.sIdentity(), hull, 0)
  }
  const solid = outline.Create().Get()
  const middleOfSolid = solid.GetCenterOfMass()
  const offset = new jolt.Vec3(-middleOfSolid.GetX(), physics.centreOfMass - middleOfSolid.GetY(), -middleOfSolid.GetZ())
  const shape = new jolt.OffsetCenterOfMassShape(solid, offset)
  const at = new jolt.RVec3(position.x, position.y, position.z)
  const creation = new jolt.BodyCreationSettings(shape, at, jolt.Quat.prototype.sIdentity(), jolt.EMotionType_Dynamic, MOVING)
  creation.mOverrideMassProperties = jolt.EOverrideMassProperties_MassAndInertiaProvided
  creation.mMassPropertiesOverride.mMass = physics.mass
  creation.mMassPropertiesOverride.mInertia = inertia.mInertia
  creation.mMotionQuality = jolt.EMotionQuality_LinearCast // at speed, a rail is thinner than one step
  creation.mEnhancedInternalEdgeRemoval = true // the edges between road triangles are not bumps
  creation.mAllowSleeping = false
  creation.mLinearDamping = physics.drag
  creation.mUserData = CAR
  const body = bodies.CreateBody(creation)
  bodies.AddBody(body.GetID(), jolt.EActivation_Activate)

  const vehicle = new jolt.VehicleConstraintSettings()
  vehicle.mForward.Set(0, 0, -1)
  vehicle.mMaxPitchRollAngle = (suspension.maxLean * Math.PI) / 180
  // How far the springs sink under the car alone: from there, the wheels just touch the ground.
  const sag = GRAVITY / (2 * Math.PI * suspension.frequency) ** 2
  const rest = Math.max(suspension.minLength, suspension.maxLength - sag)
  for (const { end, side } of WHEELS) {
    const wheel = new jolt.WheelSettingsWV()
    wheel.mPosition.Set((side * trackWidth) / 2, wheelRadius + rest - suspension.lift, (end * wheelbase) / 2)
    wheel.mWheelForward.Set(0, 0, -1)
    wheel.mRadius = wheelRadius
    wheel.mWidth = tyreWidth
    wheel.mSuspensionMinLength = suspension.minLength
    wheel.mSuspensionMaxLength = suspension.maxLength
    wheel.mSuspensionSpring.mFrequency = suspension.frequency
    wheel.mSuspensionSpring.mDamping = suspension.damping
    wheel.mMaxSteerAngle = end < 0 ? MAX_STEER : 0
    wheel.mMaxBrakeTorque = end < 0 ? brakes.front : brakes.rear
    wheel.mMaxHandBrakeTorque = end < 0 ? 0 : brakes.handbrake
    draw(wheel.mLongitudinalFriction, tyres.lengthwise)
    draw(wheel.mLateralFriction, tyres.sideways)
    vehicle.mWheels.push_back(wheel)
  }

  const settings = new jolt.WheeledVehicleControllerSettings()
  settings.mEngine.mMaxTorque = engine.maxTorque
  settings.mEngine.mMinRPM = engine.minRpm
  settings.mEngine.mMaxRPM = engine.maxRpm
  settings.mEngine.mInertia = engine.inertia
  settings.mEngine.mAngularDamping = engine.damping
  draw(settings.mEngine.mNormalizedTorque, engine.torque)
  const { mTransmission } = settings
  mTransmission.mGearRatios.clear()
  for (const ratio of gearbox.ratios) mTransmission.mGearRatios.push_back(ratio)
  mTransmission.mReverseGearRatios.clear()
  mTransmission.mReverseGearRatios.push_back(-gearbox.reverse)
  mTransmission.mSwitchTime = gearbox.shiftTime
  mTransmission.mClutchReleaseTime = gearbox.clutchReleaseTime
  mTransmission.mSwitchLatency = gearbox.shiftLatency
  mTransmission.mShiftUpRPM = gearbox.shiftUpRpm
  mTransmission.mShiftDownRPM = gearbox.shiftDownRpm
  mTransmission.mClutchStrength = gearbox.clutchStrength
  for (const [left, share] of [[0, drive.frontShare], [2, 1 - drive.frontShare]] as const) {
    if (!share) continue
    const differential = new jolt.VehicleDifferentialSettings()
    differential.mLeftWheel = left
    differential.mRightWheel = left + 1
    differential.mDifferentialRatio = gearbox.finalDrive
    differential.mLimitedSlipRatio = drive.limitedSlip
    differential.mEngineTorqueRatio = share
    settings.mDifferentials.push_back(differential)
  }
  vehicle.mController = settings
  for (const [left, stiffness] of [[0, suspension.antiRollFront], [2, suspension.antiRollRear]] as const) {
    const bar = new jolt.VehicleAntiRollBar()
    bar.mLeftWheel = left
    bar.mRightWheel = left + 1
    bar.mStiffness = stiffness
    vehicle.mAntiRollBars.push_back(bar)
  }

  const constraint = new jolt.VehicleConstraint(body, vehicle)
  constraint.SetVehicleCollisionTester(new jolt.VehicleCollisionTesterCastCylinder(WHEEL, REACH))
  system.AddConstraint(constraint)
  const listener = new jolt.VehicleConstraintStepListener(constraint)
  system.AddStepListener(listener)
  const controller = jolt.castObject(constraint.GetController(), jolt.WheeledVehicleController)
  const { callbacks, ...limits } = limitTyres(jolt, controller)
  const dispose = () => {
    system.RemoveStepListener(listener)
    system.RemoveConstraint(constraint) // nothing else holds it: gone
    const id = body.GetID()
    bodies.RemoveBody(id)
    bodies.DestroyBody(id)
    for (const object of [listener, callbacks]) jolt.destroy(object)
  }
  return { body, constraint, controller, ...limits, dispose }
}

function limitTyres(jolt: Jolt, controller: JoltModule.WheeledVehicleController): Pick<Chassis, 'setSideways' | 'setTraction'> & { callbacks: JoltModule.WheeledVehicleControllerCallbacksJS } {
  let isOn = true
  let traction = Infinity
  const callbacks = new jolt.WheeledVehicleControllerCallbacksJS()
  callbacks.OnTireMaxImpulseCallback = (_, result, load, lengthwise, sideways) => {
    const impulse = jolt.wrapPointer(result, jolt.TireMaxImpulseCallbackResult)
    impulse.mLongitudinalImpulse = load * Math.min(lengthwise, traction)
    impulse.mLateralImpulse = isOn ? load * sideways : 0
  }
  callbacks.SetWheeledVehicleController(controller)
  return { callbacks, setSideways: (value) => (isOn = value), setTraction: (most) => (traction = most) }
}

function draw(target: JoltModule.LinearCurve, points: Curve): void {
  target.Clear()
  for (const [x, y] of points) target.AddPoint(x, y)
}

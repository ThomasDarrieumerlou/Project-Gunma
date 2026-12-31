import { coupe } from './coupe'
import type { VehicleSpec } from './spec'

export type { Curve, EngineRecording, EngineSound, VehicleSpec } from './spec'

/** Every vehicle of the game. A new one is a file like coupe.ts, added here. */
export const vehicles: readonly VehicleSpec[] = [coupe]

export const defaultVehicle = coupe
